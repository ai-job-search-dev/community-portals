import { join } from "path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const CLI_PATH = join(import.meta.dir, "../src/cli.ts");
const NO_NETWORK = join(import.meta.dir, "no-network.ts");
export const FIXTURES = join(import.meta.dir, "fixtures");

export interface CLIResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export async function runCLI(args: string[], preload = NO_NETWORK): Promise<CLIResult> {
  const proc = Bun.spawn(["bun", "run", "--preload", preload, CLI_PATH, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode };
}

/**
 * Run the real CLI against a local server that replays saved responses: the
 * search feed path gets the XML fixture, an advert path gets the HTML fixture.
 * A preload rewrites fetches to https://www.jobs.nhs.uk onto that server and
 * throws for any other host, so the CLI never reaches the network.
 */
export async function runWithFixtures(
  args: string[],
  opts: { status?: number; advertHtml?: string; searchXml?: string } = {},
): Promise<{ result: CLIResult; requests: URL[] }> {
  const requests: URL[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      requests.push(url);
      if (opts.status) return new Response("", { status: opts.status });
      if (url.pathname === "/api/v1/search_xml") {
        return new Response(opts.searchXml ?? Bun.file(join(FIXTURES, "search.xml")), {
          headers: { "Content-Type": "application/xml" },
        });
      }
      if (url.pathname.startsWith("/candidate/jobadvert/")) {
        const body = opts.advertHtml ?? (await Bun.file(join(FIXTURES, "advert-C9201-26-00134.html")).text());
        return new Response(body, { headers: { "Content-Type": "text/html" } });
      }
      return new Response("", { status: 404 });
    },
  });
  let dir: string | undefined;
  try {
    dir = mkdtempSync(join(tmpdir(), "nhsjobs-fixtures-"));
    const preload = join(dir, "fetch.ts");
    writeFileSync(preload, `
      const originalFetch = globalThis.fetch;
      globalThis.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.origin !== "https://www.jobs.nhs.uk") throw new Error("Unexpected request to " + url.origin);
        return originalFetch(${JSON.stringify(server.url.origin)} + url.pathname + url.search, init);
      };
    `);
    return { result: await runCLI(args, preload), requests };
  } finally {
    server.stop(true);
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

export function parsedStderr(stderr: string): { error?: string; code?: string } {
  try {
    return JSON.parse(stderr);
  } catch {
    return {};
  }
}

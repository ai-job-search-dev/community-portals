import { join } from "path"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"

const CLI_PATH = join(import.meta.dir, "../src/cli.ts")
const NO_NETWORK = join(import.meta.dir, "no-network.ts")
export const FIXTURES = join(import.meta.dir, "fixtures")

export interface CLIResult {
  stdout: string
  stderr: string
  exitCode: number
}

export async function runCLI(args: string[], preload = NO_NETWORK): Promise<CLIResult> {
  const proc = Bun.spawn([process.execPath, "run", "--preload", preload, CLI_PATH, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode }
}

export function parseJSON<T = unknown>(result: CLIResult): T {
  if (result.exitCode !== 0) {
    throw new Error(`CLI exited with code ${result.exitCode}. stderr: ${result.stderr}`)
  }
  try {
    return JSON.parse(result.stdout) as T
  } catch {
    throw new Error(`Failed to parse JSON. stdout: ${result.stdout}\nstderr: ${result.stderr}`)
  }
}

/**
 * A canned answer for one API path: a fixture file name, an inline body, a
 * body per `page` query value (1-indexed; past the end the last one repeats),
 * or a status.
 */
export type Canned =
  | { file: string }
  | { json: unknown }
  | { pages: unknown[] }
  | { status: number; headers?: Record<string, string> }

/**
 * Run the real CLI in a child process against canned responses. A preload
 * redirects requests for exactly the given https://rest.arbeitsagentur.de
 * paths to a loopback server; any other request throws before it reaches the
 * network. Returns the URLs the CLI asked for (as the API would have seen them).
 */
export async function runWithApi(
  args: string[],
  routes: Record<string, Canned>,
): Promise<{ result: CLIResult; requests: URL[] }> {
  const requests: URL[] = []
  let server: ReturnType<typeof Bun.serve> | undefined
  let dir: string | undefined
  try {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        requests.push(new URL(`https://rest.arbeitsagentur.de${url.pathname}${url.search}`))
        const canned = Object.prototype.hasOwnProperty.call(routes, url.pathname) ? routes[url.pathname] : undefined
        if (!canned) return new Response("unexpected path", { status: 418 })
        if ("file" in canned) {
          return new Response(Bun.file(join(FIXTURES, canned.file)), { headers: { "Content-Type": "application/json" } })
        }
        if ("json" in canned) return Response.json(canned.json)
        if ("pages" in canned) {
          const page = Math.max(1, Number(url.searchParams.get("page")) || 1)
          return Response.json(canned.pages[Math.min(page, canned.pages.length) - 1])
        }
        return new Response("", { status: canned.status, headers: canned.headers })
      },
    })
    dir = mkdtempSync(join(tmpdir(), "arbeitsagentur-cli-"))
    const preload = join(dir, "fetch.ts")
    writeFileSync(
      preload,
      `
      const originalFetch = globalThis.fetch;
      const allowed = new Set(${JSON.stringify(Object.keys(routes))});
      globalThis.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.origin !== "https://rest.arbeitsagentur.de" || !allowed.has(url.pathname)) {
          throw new Error("Unexpected request in test: " + url.href);
        }
        return originalFetch(${JSON.stringify(server.url.origin)} + url.pathname + url.search, init);
      };
    `,
    )
    return { result: await runCLI(args, preload), requests }
  } finally {
    // Cleanup runs on every path, also when creating the temp dir or preload failed.
    server?.stop(true)
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
}

export const SEARCH_PATH = "/jobboerse/jobsuche-service/pc/v6/jobs"

export function detailPath(ref: string): string {
  return `/jobboerse/jobsuche-service/pc/v4/jobdetails/${encodeURIComponent(Buffer.from(ref).toString("base64"))}`
}

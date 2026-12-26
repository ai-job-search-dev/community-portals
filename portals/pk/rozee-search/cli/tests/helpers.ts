import { join } from "path";
import { tmpdir } from "os";
import { rmSync } from "fs";

const CLI_PATH = join(import.meta.dir, "../src/cli.ts");

export interface CLIResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export async function runCLI(args: string[]): Promise<CLIResult> {
  const proc = Bun.spawn(["bun", "run", CLI_PATH, ...args], {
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

export function parseJSON<T = unknown>(result: CLIResult): T {
  if (result.exitCode !== 0) {
    throw new Error(
      `CLI exited with code ${result.exitCode}. stderr: ${result.stderr}`
    );
  }
  try {
    return JSON.parse(result.stdout) as T;
  } catch {
    throw new Error(
      `Failed to parse JSON. stdout: ${result.stdout}\nstderr: ${result.stderr}`
    );
  }
}

const MOCK_PATH = join(import.meta.dir, "mock-fetch.ts");

/**
 * Run the CLI with fetch replaced by tests/mock-fetch.ts: requests to Rozee's
 * search path get `fixture`, anything else fails. Returns the URLs requested.
 */
export async function runCLIMocked(
  args: string[],
  fixture: string,
): Promise<CLIResult & { requests: string[] }> {
  const log = join(tmpdir(), `rozee-req-${process.pid}-${Math.random().toString(36).slice(2)}.log`);
  const proc = Bun.spawn(["bun", `--preload=${MOCK_PATH}`, CLI_PATH, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ROZEE_FIXTURE: fixture, ROZEE_REQUEST_LOG: log },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const file = Bun.file(log);
  const requests = (await file.exists()) ? (await file.text()).split("\n").filter(Boolean) : [];
  if (await file.exists()) rmSync(log);
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode, requests };
}

import { join } from 'node:path'

/** Run the CLI as a person does, with tests/site.ts in place of the network. */
export async function runCLI(...args: string[]): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const run = Bun.spawn([process.execPath, '--preload', join(import.meta.dir, 'site.ts'), join(import.meta.dir, '../src/cli.ts'), ...args], { stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr, exitCode] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited])
  return { stdout, stderr, exitCode }
}
/** The code of a refused call: nothing on stdout, one JSON error on stderr, exit 1. */
export async function refusal(...args: string[]): Promise<string> {
  const { stdout, stderr, exitCode } = await runCLI(...args)
  const error = JSON.parse(stderr)
  if (stdout !== '' || exitCode !== 1 || Object.keys(error).join() !== 'error,code' || !error.error) throw new Error(`Not a clean refusal: ${exitCode} ${stdout} ${stderr}`)
  return error.code
}
/** The code an in-process call is refused with. */
export async function codeOf(call: () => unknown): Promise<string> {
  try { await call() } catch (error) { return String((error as { code?: unknown }).code) }
  return 'no error'
}

// Preload for CLI-level tests: no real network. Requests to Rozee's search
// path are answered with the fixture named by ROZEE_FIXTURE and logged to
// ROZEE_REQUEST_LOG; any other request fails the run.
import { appendFileSync, readFileSync } from "fs";

globalThis.fetch = (async (input: string | URL | Request) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const log = process.env.ROZEE_REQUEST_LOG;
  if (log) appendFileSync(log, url + "\n");
  const u = new URL(url);
  if (u.hostname !== "www.rozee.pk" || !u.pathname.startsWith("/job/jsearch/")) {
    throw new Error(`unexpected external request in test: ${url}`);
  }
  const body = readFileSync(process.env.ROZEE_FIXTURE!, "utf8");
  return new Response(body, { status: 200, headers: { "content-type": "text/html" } });
}) as unknown as typeof fetch;

import "./no-network";
import { afterEach, expect, test } from "bun:test";
import { htmlFetch } from "../src/helpers";

// A local server stands in for the board; the guard is lifted only for it.
const guarded = globalThis.fetch;
let server: ReturnType<typeof Bun.serve> | undefined;

function serve(handler: (path: string) => Response): string[] {
  const hits: string[] = [];
  server = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      hits.push(path);
      return handler(path);
    },
  });
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(input)).hostname !== "localhost") throw new Error("network access is blocked in tests");
    return Bun.fetch(input, init);
  }) as typeof fetch;
  return hits;
}

afterEach(() => {
  server?.stop(true);
  globalThis.fetch = guarded;
});

test("htmlFetch refuses a redirect instead of requesting the target", async () => {
  const hits = serve((path) =>
    path === "/search.php" ? Response.redirect(`http://localhost:${server!.port}/user/login`, 302) : new Response("SECRET"),
  );
  await expect(htmlFetch(`http://localhost:${server!.port}/search.php`)).rejects.toThrow();
  expect(hits).toEqual(["/search.php"]);
});

test("htmlFetch retries a 503 and returns the next page", async () => {
  let calls = 0;
  serve(() => (++calls === 1 ? new Response("busy", { status: 503 }) : new Response("ok")));
  expect(await htmlFetch(`http://localhost:${server!.port}/search.php`)).toBe("ok");
  expect(calls).toBe(2);
});

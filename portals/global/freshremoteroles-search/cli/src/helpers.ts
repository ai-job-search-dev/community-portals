export const origin = "https://freshremoteroles.com"
export const jobs = "/api/v1/jobs"
export const idPattern = /^[a-f0-9]{32}$/

export class PortalError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export function check(value: unknown, message: string, code = "BAD_RESPONSE"): asserts value {
  if (!value) throw new PortalError(code, message)
}

export function clean(text: string) {
  return text.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu,
    "",
  )
}

export function retryDelay(attempt: number, header: string | null) {
  const wait = header && /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header ?? "") - Date.now()
  return Math.max(1000 * (2 ** attempt + Math.random()), Number.isNaN(wait) ? 0 : wait)
}

export function client() {
  let earliest = 0
  async function get(path: string) {
    for (let attempt = 0; ; attempt++) {
      if (Date.now() < earliest) await Bun.sleep(earliest - Date.now())
      if (path !== "/robots.txt") earliest = Date.now() + 2100
      const response = await fetch(origin + path, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; freshremoteroles-cli/1.0)" },
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      })
      if (response.ok) return response
      await response.body?.cancel()
      if (response.status === 404) throw new PortalError("NOT_FOUND", "Resource not found.")
      if (response.status === 409)
        throw new PortalError("STALE_SNAPSHOT", "Catalog changed. Run the command again.")
      if ((response.status !== 429 && response.status < 500) || attempt >= 5)
        throw new PortalError("HTTP_ERROR", "HTTP " + response.status)
      const delay = retryDelay(attempt, response.headers.get("Retry-After"))
      check(delay <= 60000, "Server requested a longer wait. Try again later.", "RETRY_LATER")
      await Bun.sleep(delay)
    }
  }

  return {
    async checkPolicy() {
      const body = await (await get("/robots.txt")).text()
      // Fail closed on changes to the board's known rules.
      const rules = body
        .split("\n")
        .map((line) => line.split("#")[0].trim())
        .filter(Boolean)
        .filter((line) => !/^sitemap:/i.test(line))
        .sort()
      const expected = [
        "User-agent: *",
        "Disallow: /*?",
        "Disallow: /search",
        "Allow: /api/v1/jobs?",
        "Allow: /api/v1/jobs/",
      ].sort()
      check(
        JSON.stringify(rules) === JSON.stringify(expected),
        "The published robots policy does not match the reviewed API rules.",
        "POLICY_CHANGED",
      )
    },
    async read(path: string) {
      check(/^\/api\/v1\/jobs(?:\/[a-f0-9]{32})?(?:\?[^#]*)?$/.test(path), "Unexpected API path.")
      const data: unknown = await (await get(path)).json()
      check(
        data &&
          typeof data === "object" &&
          "snapshot" in data &&
          typeof data.snapshot === "string" &&
          idPattern.test(data.snapshot),
        "Invalid snapshot.",
      )
      return data as Record<string, unknown> & { snapshot: string }
    },
  }
}

export type Client = ReturnType<typeof client>

export function continuation(path: unknown, base: string, snapshot: string, field: string, number: number) {
  if (path === null) return null
  check(typeof path === "string" && path.startsWith(base + "?"), "Unexpected continuation.")
  const query = new URL(path, origin).searchParams
  check(query.get("snapshot") === snapshot && query.get(field) === String(number), "Invalid continuation.")
  return path
}

export function card(value: unknown) {
  check(value && typeof value === "object", "Expected a job.")
  const row = value as Record<string, unknown>
  check(
    typeof row.id === "string" &&
      idPattern.test(row.id) &&
      typeof row.title === "string" &&
      typeof row.company === "string" &&
      typeof row.published_at === "string" &&
      Number.isFinite(Date.parse(row.published_at)) &&
      typeof row.url === "string" &&
      row.url.startsWith(origin + "/jobs/"),
    "Invalid listing.",
  )
  const oneLine = (s: string) => clean(s).replace(/\s+/g, " ").trim()
  const url = new URL(row.url)
  check(/^\/jobs\/[a-z0-9-]+$/.test(url.pathname), "Invalid listing URL.")
  const title = oneLine(row.title)
  check(title, "Empty listing title.")
  let salary: string | null = null
  if (row.salary != null) {
    check(typeof row.salary === "object" && "label" in row.salary && typeof row.salary.label === "string", "Invalid salary.")
    salary = oneLine(row.salary.label)
  }
  const technologies = row.technologies ?? []
  check(
    Array.isArray(technologies) && technologies.every((item) => typeof item?.label === "string"),
    "Invalid technologies.",
  )
  return {
    id: row.id,
    title,
    company: oneLine(row.company),
    location: typeof row.location === "string" ? oneLine(row.location) : null,
    date: oneLine(row.published_at),
    url: url.href,
    salary,
    technologies: technologies.map((t: { label: string }) => oneLine(t.label)),
  }
}

export type Card = ReturnType<typeof card>
export function plain(job: Card) {
  return [job.title, job.company, job.location, job.salary, job.date, job.id, job.url].filter(Boolean).join("\n")
}

import { card, check, continuation, jobs, plain, type Card, type Client } from "../helpers.ts"

export async function* pages(api: Client, country?: string) {
  let path: string | null = country ? jobs + "?country=" + country : jobs
  let snapshot: string | undefined
  for (let page = 1; path; page++) {
    check(page <= 500, "Too many pages. Narrow the search with --location.")
    const data = await api.read(path)
    snapshot ??= data.snapshot
    check(snapshot === data.snapshot && data.page === page && Array.isArray(data.jobs), "Invalid result page.")
    for (const row of data.jobs) yield card(row)
    path = continuation(data.next, jobs, snapshot, "page", page + 1)
  }
}

type Options = { country?: string; query?: string; jobage?: number; page: number; limit: number; format: string }

export async function search(api: Client, options: Options) {
  const { query, country, page, jobage, limit, format } = options
  const terms = query?.trim().toLowerCase().split(/\s+/) ?? []
  const cutoff = jobage === undefined ? -Infinity : Date.now() - jobage * 86400000
  const results: Card[] = []
  let skip = (page - 1) * limit
  for await (const job of pages(api, country)) {
    const text = [job.title, job.company, ...job.technologies].join(" ").toLowerCase()
    if (Date.parse(job.date) < cutoff || !terms.every((term) => text.includes(term))) continue
    if (skip > 0) {
      skip--
      continue
    }
    results.push(job)
    if (results.length === limit) break
  }
  if (format === "plain") return results.map(plain).join("\n\n")
  if (format === "table")
    return [
      "Title\tCompany\tLocation\tDate\tPay\tID\tURL",
      ...results.map((j) => [j.title, j.company, j.location, j.date, j.salary, j.id, j.url].join("\t")),
    ].join("\n")
  return JSON.stringify({ meta: { count: results.length, page }, results })
}

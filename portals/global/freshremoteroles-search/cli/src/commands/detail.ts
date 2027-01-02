import {
  check,
  clean,
  continuation,
  idPattern,
  jobs,
  origin,
  plain,
  card,
  PortalError,
  type Client,
} from "../helpers.ts"
import { pages } from "./search.ts"

export async function detail(api: Client, reference: string, format: string) {
  let id = reference
  if (!idPattern.test(reference)) {
    check(
      reference.startsWith(origin + "/jobs/") && /^\/jobs\/[a-z0-9-]+$/.test(new URL(reference).pathname),
      "Pass a result ID or FreshRemoteRoles listing URL.",
      "BAD_ID",
    )
    id = ""
    for await (const candidate of pages(api)) {
      if (new URL(candidate.url).pathname === new URL(reference).pathname) {
        id = candidate.id
        break
      }
    }
    if (!id) throw new PortalError("NOT_FOUND", "Listing no longer in the catalog.")
  }
  const base = jobs + "/" + id
  let path: string | null = base + "?include=description"
  let snapshot: string | undefined
  let job: ReturnType<typeof card> | undefined
  const parts: string[] = []
  for (let part = 1; path; part++) {
    check(part <= 100, "Too many description parts.")
    const data = await api.read(path)
    snapshot ??= data.snapshot
    check(snapshot === data.snapshot && data.id === id, "Mismatched job detail.")
    job ??= card(data)
    if (data.description !== null) {
      check(typeof data.description === "string", "Missing description part.")
      parts.push(data.description)
    } else check(part === 1 && data.next_description === null, "Incomplete description.")
    path = continuation(data.next_description, base, snapshot, "part", part + 1)
  }
  check(job, "Empty job detail.")
  const description = parts.length ? clean(parts.join("")) : null
  if (format === "plain") return [plain(job), description].filter(Boolean).join("\n\n")
  return JSON.stringify({ ...job, description })
}

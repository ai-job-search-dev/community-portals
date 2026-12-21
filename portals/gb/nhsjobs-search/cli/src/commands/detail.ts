import { DETAIL_URL, boardFetch, parseAdvert, stripInvisible, writeError, type ApplyState } from "../helpers.js"

const STATUS_LABEL: Record<ApplyState, string> = {
  open: "OPEN (apply link present)",
  closed: "CLOSED",
  unknown: "UNKNOWN (no apply link found)",
}

export interface DetailOpts {
  id: string
  format: "json" | "plain"
}

const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9-]{2,63}$/
const NHS_HOSTS = new Set(["www.jobs.nhs.uk", "beta.jobs.nhs.uk", "jobs.nhs.uk"])

/**
 * Accept an advert reference ("C9201-26-00134") or an NHS Jobs advert URL on
 * www./beta.jobs.nhs.uk (the feed links to beta, the site serves www). Any other
 * host is rejected, so a Trac or employer link never fetches an unrelated advert.
 */
export function normalizeId(input: string): string | null {
  const trimmed = input.trim()
  if (REFERENCE.test(trimmed)) return trimmed
  const hasScheme = /^https?:\/\//i.test(trimmed)
  if (!hasScheme && !/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(trimmed)) return null
  let parsed: URL
  try {
    parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
  if (!NHS_HOSTS.has(parsed.hostname.toLowerCase())) return null
  const m = parsed.pathname.match(/^\/candidate\/jobadvert\/([^/]+)\/?$/)
  if (!m) return null
  const ref = decodeURIComponent(m[1])
  return REFERENCE.test(ref) ? ref : null
}

export async function runDetail(opts: DetailOpts): Promise<number> {
  const ref = normalizeId(opts.id)
  if (!ref) {
    writeError(`Could not parse an NHS Jobs advert reference from "${opts.id}"`, "BAD_ID")
    return 1
  }
  try {
    const html = await boardFetch(`${DETAIL_URL}/${encodeURIComponent(ref)}`, "text/html")
    if (!html) {
      writeError("Advert not found", "NOT_FOUND")
      return 1
    }
    const job = stripInvisible(parseAdvert(html, ref))
    if (opts.format === "plain") {
      const lines = [
        job.title,
        `${job.company || "—"} · ${job.location || "—"}`,
        "",
        job.band ? `Band: ${job.band}${job.payScheme ? ` (${job.payScheme})` : ""}` : "",
        job.salary ? `Salary: ${job.salary}` : "",
        job.contractType ? `Contract: ${job.contractType}` : "",
        job.workingPattern ? `Working pattern: ${job.workingPattern}` : "",
        job.date ? `Posted: ${job.date}` : "",
        job.closingDate ? `Closes: ${job.closingDate}` : "",
        `Status: ${STATUS_LABEL[job.applyState]}`,
        "",
        job.description || "(no description)",
        "",
        `URL: ${job.url}`,
        job.applyUrl ? `Apply: ${job.applyUrl}` : "",
      ].filter((l, i, all) => l !== "" || (i > 0 && all[i - 1] !== ""))
      process.stdout.write(lines.join("\n").trim() + "\n")
    } else {
      process.stdout.write(JSON.stringify(job, null, 2) + "\n")
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "DETAIL_FAILED")
    return 1
  }
}

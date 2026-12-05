import { DETAIL_URL, htmlFetch, idFromPath, parseJobDetail, stripInvisible, writeError } from "../helpers.js"

export interface DetailOpts {
  id: string
  format: "json" | "plain"
}

const KARIYER_HOST = /(^|\.)kariyer\.net$/i

/**
 * Accept a raw job id, a kariyer.net posting URL (with or without scheme), or
 * a bare slug ending in the id ("...-stajyer-4606587"). A URL on any other
 * host is rejected, so an external apply link never fetches an unrelated
 * posting that happens to share a number. Host and path go through real URL
 * parsing, so look-alike hosts and userinfo tricks are rejected too.
 */
export function normalizeId(input: string): string | null {
  const trimmed = input.trim()
  if (/^\d{5,}$/.test(trimmed)) return trimmed

  const hasScheme = /^https?:\/\//i.test(trimmed)
  if (hasScheme || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    let parsed: URL
    try {
      parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`)
    } catch {
      return null
    }
    if (!KARIYER_HOST.test(parsed.hostname)) return null
    const m = parsed.pathname.match(/^\/is-ilani\/(?:[^/]*-)?(\d{5,})\/?$/)
    return m ? m[1] : null
  }

  if (/^[a-z0-9-]+$/i.test(trimmed)) return idFromPath(trimmed)
  return null
}

export async function runDetail(opts: DetailOpts): Promise<number> {
  const id = normalizeId(opts.id)
  if (!id) {
    writeError(`Could not parse a Kariyer.net job id from "${opts.id}"`, "BAD_ID")
    return 1
  }
  try {
    // /is-ilani/<id> redirects to the canonical slug URL.
    const url = `${DETAIL_URL}/${id}`
    const html = await htmlFetch(url)
    if (!html || !/data-test="job-title"/.test(html)) {
      writeError("Job not found", "NOT_FOUND")
      return 1
    }
    const canonical = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1] ?? url
    const job = stripInvisible(parseJobDetail(html, id, canonical))

    if (opts.format === "plain") {
      const lines = [
        job.title,
        `${job.company || "—"} · ${job.location || "—"}`,
        "",
        job.features.length ? `Özellikler: ${job.features.join(" · ")}` : "",
        job.criteria.length ? `Aday kriterleri: ${job.criteria.join(" · ")}` : "",
        job.date ? `Yayın: ${job.date}` : "",
        job.closingDate ? `Son başvuru: ${job.closingDate}` : "",
        job.updated ? `Güncelleme: ${job.updated}` : "",
        job.applicationCount ? `Başvuru sayısı: ${job.applicationCount}` : "",
        `Status: ${job.isActive ? "ACTIVE" : "CLOSED / EXPIRED"}`,
        "",
        job.description || "(no description)",
        "",
        job.benefits.length ? `Yan haklar: ${job.benefits.join(", ")}` : "",
        `URL: ${job.url}`,
      ].filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""))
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

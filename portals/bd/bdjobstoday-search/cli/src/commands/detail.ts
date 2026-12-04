import { DETAIL_URL, htmlFetch, parseJobDetail, stripInvisible, writeError } from "../helpers.js"

export interface DetailOpts {
  input: string
  format: "json" | "plain"
}

/** Accept a bare id, a job_details.php?id= URL, or a relative link from a result row. */
export function extractId(input: string): string | null {
  const trimmed = input.trim()
  if (/^\d+$/.test(trimmed)) return trimmed
  const m = /job_details\.php\?id=(\d+)/i.exec(trimmed)
  if (m) return m[1]
  const q = /[?&]id=(\d+)/.exec(trimmed)
  return q ? q[1] : null
}

function renderPlain(d: ReturnType<typeof parseJobDetail>): string {
  const lines = [
    d.title || "(untitled)",
    `  ${d.company || "—"}`,
    `  deadline: ${d.deadline || "—"} · posted: ${d.publishedDate || "—"} · source: ${d.source || "—"}`,
    `  id: ${d.id}`,
    `  ${d.url}`,
  ]
  if (d.website) lines.push(`  web: ${d.website}`)
  if (d.description) lines.push("", d.description)
  return lines.join("\n")
}

export async function runDetail(opts: DetailOpts): Promise<number> {
  const id = extractId(opts.input)
  if (!id) {
    writeError(`Not a job id or job_details.php URL: ${opts.input}`, "INVALID_ID")
    return 1
  }

  try {
    const html = await htmlFetch(`${DETAIL_URL}?id=${id}`)
    if (!html) {
      writeError(`Job ${id} not found`, "NOT_FOUND")
      return 1
    }
    const detail = stripInvisible(parseJobDetail(html, id))
    if (!detail.isActive) {
      writeError(`Job ${id} not found`, "NOT_FOUND")
      return 1
    }

    if (opts.format === "plain") {
      process.stdout.write(renderPlain(detail) + "\n")
    } else {
      process.stdout.write(JSON.stringify(detail, null, 2) + "\n")
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "DETAIL_FAILED")
    return 1
  }
}

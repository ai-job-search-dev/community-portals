import { apiFetch, detailUrl, formatSalary, mapDetail, normalizeRef, stripInvisible, writeError } from "../helpers.js"

export interface DetailOpts {
  id: string
  format: "json" | "plain"
}

export async function runDetail(opts: DetailOpts): Promise<number> {
  const ref = normalizeRef(opts.id)
  if (!ref) {
    writeError(
      `Could not parse a BA reference number from "${opts.id}" - pass the id from search (e.g. 10001-1003552327-S) or a www.arbeitsagentur.de/jobsuche/jobdetail/ URL`,
      "BAD_ID",
    )
    return 1
  }
  try {
    const data = await apiFetch(detailUrl(ref))
    if (data === null) {
      writeError("Job not found (expired or withdrawn)", "NOT_FOUND")
      return 1
    }
    const raw = data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null
    const mapped = raw ? mapDetail(raw) : null
    if (!mapped) {
      writeError("detail endpoint returned no usable posting", "DETAIL_FAILED")
      return 1
    }
    const job = stripInvisible(mapped)

    if (opts.format === "plain") {
      const lines = [
        job.title,
        `${job.company || "—"} · ${job.location || "—"}`,
        "",
        job.workTime ? `Working time: ${job.workTime}` : null,
        job.contract ? `Contract: ${job.contract}` : null,
        formatSalary(job) ? `Salary (as stated by the employer): ${formatSalary(job)}` : null,
        job.startDate ? `Start: ${job.startDate}` : null,
        job.remotePossible ? "Remote work possible" : null,
        job.temporaryAgency ? "Temporary staffing agency (Arbeitnehmerüberlassung)" : null,
        job.date ? `Published: ${job.date}` : null,
        job.externalUrl
          ? `Partner board: ${job.partner || "external"} - the full posting is at ${job.externalUrl} (not fetched by this CLI)`
          : null,
        "",
        job.description || "(no description)",
        "",
        `URL: ${job.url}`,
        // Missing fields are null; the "" separators are kept on purpose.
      ].filter((l): l is string => l !== null)
      process.stdout.write(lines.join("\n") + "\n")
    } else {
      process.stdout.write(JSON.stringify(job, null, 2) + "\n")
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "DETAIL_FAILED")
    return 1
  }
}

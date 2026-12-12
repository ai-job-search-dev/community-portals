import { BadIdError, ParseError, cleanDeep, fetchDetail, stripControl, writeError } from "../helpers.js"

export interface DetailOpts { id: string; format: string }

export async function runDetail(o: DetailOpts): Promise<number> {
  try {
    const job = await fetchDetail(o.id)
    if (!job) {
      writeError(`No posting found for "${o.id.slice(0, 200)}".`, "NOT_FOUND")
      return 1
    }
    if (o.format === "plain") {
      const lines = [
        job.title,
        `${job.company ?? "?"} — ${job.location ?? "?"}`,
        job.employmentType ? `Employment: ${job.employmentType}` : "",
        job.date ? `Posted: ${job.date}` : "",
        job.deadline ? `Closes: ${job.deadline}` : "",
        job.url,
        "",
        job.description ?? "(no description)",
      ].filter((l, i) => l !== "" || i === 6)
      process.stdout.write(stripControl(lines.join("\n"), true) + "\n")
    } else {
      process.stdout.write(JSON.stringify(cleanDeep(job, true), null, 2) + "\n")
    }
    return 0
  } catch (e) {
    if (e instanceof BadIdError) {
      writeError(e.message, "BAD_ID")
      return 1
    }
    if (e instanceof ParseError) {
      writeError(e.message, "PARSE_FAILED")
      return 1
    }
    writeError(e instanceof Error ? e.message : String(e), "REQUEST_FAILED")
    return 1
  }
}

import { BadIdError, ParseError, cleanOutput, fetchDetail, writeError } from "../helpers.js"

export interface DetailOpts { id: string; format: string }

export async function runDetail(o: DetailOpts): Promise<number> {
  try {
    const raw = await fetchDetail(o.id)
    if (!raw) {
      writeError(`No posting found for "${o.id.slice(0, 200)}" (it may have closed).`, "NOT_FOUND")
      return 1
    }
    // The output boundary: every format reads the cleaned value.
    const job = cleanOutput(raw, true)
    if (o.format === "plain") {
      const salary = job.salaryMin || job.salaryMax
        ? `Salary: ${job.currency ?? ""} ${job.salaryMin ?? "?"} - ${job.salaryMax ?? "?"}`.replace(/\s+/g, " ")
        : ""
      const head = [
        job.title,
        `${job.company ?? "?"} — ${job.location ?? "?"}`,
        job.employmentType ? `Employment: ${job.employmentType}` : "",
        job.experience ? `Experience: ${job.experience}` : "",
        salary,
        job.date ? `Posted: ${job.date}` : "",
        job.deadline ? `Apply by: ${job.deadline}` : "",
        job.source ? `Listed via: ${job.source}` : "",
        Array.isArray(job.skills) && job.skills.length ? `Skills: ${job.skills.join(", ")}` : "",
        job.url,
      ].filter((l) => l !== "")
      process.stdout.write([...head, "", job.description ?? "(no description)"].join("\n") + "\n")
    } else {
      process.stdout.write(JSON.stringify(job, null, 2) + "\n")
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

import { BASE_URL, normalizeId, parseDetail, stripInvisible, textFetch, writeError } from "../helpers.js"

export async function runDetail(input: string, format: "json" | "plain"): Promise<number> {
  const id = normalizeId(input)
  if (!id) {
    writeError(`Not an ACT Government job id or URL: "${input}"`, "BAD_ID")
    return 1
  }
  try {
    const html = await textFetch(`${BASE_URL}/jobs/${id}`)
    if (!html) {
      writeError("Job not found; it may have closed", "NOT_FOUND")
      return 1
    }
    const job = stripInvisible(parseDetail(html, id))
    if (!job) {
      writeError("The page loaded but held no readable posting", "PARSE_FAILED")
      return 1
    }
    if (format === "json") {
      process.stdout.write(JSON.stringify(job, null, 2) + "\n")
      return 0
    }
    process.stdout.write(
      [
        job.title,
        `${job.company} · ${job.location}`,
        `Classification: ${job.classification ?? "-"}`,
        `Salary: ${job.salary ?? "-"}`,
        `Type: ${job.employmentType ?? "-"}`,
        `Posted: ${job.date ?? "-"} · Closes: ${job.deadline ?? "-"}`,
        "",
        job.description ?? "(no description)",
        "",
        `URL: ${job.url}`,
      ].join("\n") + "\n",
    )
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "DETAIL_FAILED")
    return 1
  }
}

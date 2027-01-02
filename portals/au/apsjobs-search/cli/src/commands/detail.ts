import { CliError, fetchJob, isRestricted, normalizeId, writeError } from "../helpers.js"

export async function runDetail(input: string, format: "json" | "plain"): Promise<number> {
  const id = normalizeId(input)
  if (!id) {
    writeError(`Not an APSJobs job id or link: "${input}"`, "BAD_ID")
    return 1
  }
  try {
    const job = await fetchJob(id)
    if (!job) {
      writeError("Job not found; it may have closed", "NOT_FOUND")
      return 1
    }
    if (format === "json") {
      process.stdout.write(JSON.stringify(job, null, 2) + "\n")
      return 0
    }
    process.stdout.write(
      [
        job.title,
        `${job.company ?? "-"} · ${job.location ?? "-"}`,
        `Classification: ${job.classification ?? "-"}`,
        `Salary: ${job.salary ?? "-"}`,
        `Type: ${job.employmentType ?? "-"} · Office: ${job.officeArrangement ?? "-"}`,
        `Posted: ${job.date ?? "-"} · Closes: ${job.deadline ?? "-"}`,
        `Vacancy: ${job.vacancyNumber ?? "-"} · Contact: ${job.contact ?? "-"}`,
        `Programs and initiatives: ${job.initiatives ?? "-"}${isRestricted(job) ? " (limited to certain applicants)" : ""}`,
        "",
        job.description ?? "(no description)",
        "",
        `Apply: ${job.applyUrl ?? "-"}`,
        `URL: ${job.url}`,
      ].join("\n") + "\n",
    )
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), e instanceof CliError ? e.code : "DETAIL_FAILED")
    return 1
  }
}

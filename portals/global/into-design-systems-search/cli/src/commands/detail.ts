import { AdapterError, asRecord, asString, callTool, normalizeSearchJob } from "../helpers.js"

export interface DetailOpts {
  slug: string
  format: "json" | "plain"
}

export function normalizeSlug(input: string): string | null {
  if (/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(input)) return input
  const match = input.match(/^(?:https?:\/\/)?jobs\.intodesignsystems\.com\/jobs\/([a-z0-9-]+)\/?(?:[?#].*)?$/i)
  return match?.[1] ?? null
}

/** Only the posting's own fields: the board also sends notes that instruct AI agents. */
function posting(value: unknown) {
  const job = asRecord(value)
  const list = (items: unknown) => (Array.isArray(items) ? items : [])
  return {
    ...normalizeSearchJob(job),
    employmentType: asString(job.employmentType),
    salary: job.salary ?? null,
    responsibilities: list(job.responsibilities),
    requirements: list(job.requirements),
    aiRequirements: list(job.aiRequirements),
    listingExpires: asString(job.listingExpires),
  }
}

function plain(job: ReturnType<typeof posting>): string {
  const { min, max, currency, unit } = asRecord(job.salary)
  const amount = [min != null && `min ${min}`, max != null && `max ${max}`].filter(Boolean).join(", ")
  const terms = [job.workType, job.employmentType].filter(Boolean).join(" · ")
  return [
    job.title,
    `${job.company ?? "—"} · ${job.location ?? "—"} · ${job.date ?? "—"}`,
    terms,
    amount ? `Salary: ${[amount, currency, unit && `per ${unit}`].filter(Boolean).join(" ")}` : "",
    job.summary ?? "",
    job.responsibilities.length ? `Responsibilities:\n${job.responsibilities.join("\n")}` : "",
    job.requirements.length ? `Requirements:\n${job.requirements.join("\n")}` : "",
    // Last, so the one action a reader takes from this view is the final line.
    job.url ? `\nApply: ${job.url}` : "",
  ]
    .filter(Boolean)
    .join("\n")
}

export async function runDetail(opts: DetailOpts): Promise<void> {
  const job = posting(await callTool<unknown>("get_job", { slug: opts.slug }))
  if (!job.title) throw new AdapterError("MCP reply had no posting", "MCP_PROTOCOL_ERROR")
  process.stdout.write((opts.format === "plain" ? plain(job) : JSON.stringify(job, null, 2)) + "\n")
}

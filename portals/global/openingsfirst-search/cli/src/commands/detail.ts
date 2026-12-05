import { pageGet, CLIError, normalizeId, stripInvisible, toDetail, type Format, type Getter } from '../helpers.js'

export async function detail(input: string, get: Getter = pageGet) {
  const id = normalizeId(input)
  if (!id) throw new CLIError('Expected a numeric job ID or an openingsfirst.com/job/<id> URL', 'BAD_ID')
  const page = await get(`/job/${id}`)
  if (page === null) throw new CLIError('Job not found or closed', 'NOT_FOUND')
  return stripInvisible(toDetail(page.html, id))
}
export async function runDetail(input: string, format: Format): Promise<void> {
  const job = await detail(input)
  const output = format === 'json' ? JSON.stringify(job, null, 2) : [
    job.title, `${job.company ?? '—'} · ${job.location ?? '—'}`,
    `Posted: ${job.date ?? 'unknown'}`, `Employment: ${job.employmentType ?? 'unknown'}`,
    `Experience: ${job.experienceMonths === null ? 'unknown' : job.experienceMonths % 12 === 0 ? `${job.experienceMonths / 12} year${job.experienceMonths === 12 ? '' : 's'}` : `${job.experienceMonths} months`}`,
    `Salary: ${job.salary ?? 'not stated'}`, `Company site: ${job.companySite ?? 'unknown'}`,
    '', job.description ?? '(no description)', '', `URL: ${job.url}`,
  ].join('\n')
  process.stdout.write(output + '\n')
}

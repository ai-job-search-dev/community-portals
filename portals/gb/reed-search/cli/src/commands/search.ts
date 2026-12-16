import { search, renderOutput, writeError, type JobCard } from "../helpers.js"

export interface SearchOpts {
  query?: string
  location?: string
  proximity?: number
  jobage?: number
  permanent?: boolean
  remote?: boolean
  page: number
  limit?: number
  format: string
}

export async function runSearch(o: SearchOpts): Promise<number> {
  try {
    const perPage = o.limit ?? 25
    const jobs = await search({ query: o.query, location: o.location, proximity: o.proximity, jobage: o.jobage, permanent: o.permanent, remote: o.remote, page: o.page })
    const pageJobs: JobCard[] = jobs.slice(0, perPage)
    process.stdout.write(renderOutput(pageJobs, o.page, o.format) + "\n")
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "REQUEST_FAILED")
    return 1
  }
}

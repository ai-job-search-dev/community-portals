import { PAGE_SIZE, renderOutput, search, withinDays, writeError, type JobCard } from "../helpers.js"

export interface SearchOpts {
  query: string
  cityId?: string
  jobage?: number
  page: number
  limit?: number
  format: string
}

export async function runSearch(o: SearchOpts): Promise<number> {
  try {
    const { total, jobs } = await search({ query: o.query, cityId: o.cityId, page: o.page })
    // Rozee has no posting-age parameter: --jobage filters the fetched page client-side.
    const kept: JobCard[] = jobs.filter((j) => withinDays(j.date, o.jobage)).slice(0, o.limit ?? PAGE_SIZE)
    process.stdout.write(renderOutput(kept, o.page, o.format, total) + "\n")
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "REQUEST_FAILED")
    return 1
  }
}

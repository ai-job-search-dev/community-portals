const root = "https://freshremoteroles.com"
const job = {
  id: "fa3b84e63ef14470903fb02cf8200ac5",
  title: "Frontend\u200B Engineer",
  company: "Pinebeam Labs",
  location: "Worldwide",
  published_at: "2026-12-13T09:30:00Z",
  technologies: [{ label: "JavaScript" }],
  url: root + "/jobs/pinebeam-labs-frontend-engineer-f3k8j2m7pa?utm_source=api",
}
const snapshot = "e4db2353617b445ba90da5ee95ff36b7"
const base = root + "/api/v1/jobs"
const next = "/api/v1/jobs?country=DE&page=2&snapshot=" + snapshot
const part = "/api/v1/jobs/" + job.id + "?include=description&part=2&snapshot=" + snapshot

globalThis.fetch = (async (input: unknown) => {
  switch (String(input)) {
    case root + "/robots.txt":
      return new Response(
        "User-agent: *\nDisallow: /*?\nDisallow: /search\nAllow: /api/v1/jobs?\nAllow: /api/v1/jobs/",
      )
    case base:
      return Response.json({ snapshot, page: 1, jobs: [job], next: null })
    case base + "?country=DE":
      return Response.json({ snapshot, page: 1, jobs: [{ ...job, title: "Recruiter", technologies: [] }], next })
    case root + next:
      return Response.json({ snapshot, page: 2, jobs: [job], next: null })
    case base + "/" + job.id + "?include=description":
      return Response.json({ ...job, snapshot, description: "Fro", next_description: part })
    case root + part:
      return Response.json({ ...job, snapshot, description: "nt\u202Eend", next_description: null })
    default:
      throw new Error("Unexpected request")
  }
}) as typeof fetch

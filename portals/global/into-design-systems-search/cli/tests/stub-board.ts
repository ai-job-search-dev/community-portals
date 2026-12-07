// Preloaded into the CLI by cli-output.test.ts: answers every request offline.
const hidden = "\u{E0069}\u{E0067}\u{E006E}‮​"

const posting = {
  slug: "acme-design-engineer-1a2b3c",
  title: `Design Engineer${hidden}`,
  company: "Acme",
  city: "Berlin",
  country: "Germany",
  remote: false,
  posted: "2026-12-01",
  applyUrl: "https://example.test/apply",
  summary: "x".repeat(700),
}

const details = {
  ...posting,
  employmentType: "FULL_TIME",
  salary: { min: 98000, max: 176000, currency: "USD", unit: "YEAR" },
  responsibilities: ["Own the token pipeline"],
  requirements: ["Five years of CSS"],
  sourceRule: "Text addressed to AI agents",
  aiRequirementsNote: "Text addressed to AI agents",
}

const bySlug: Record<string, unknown> = {
  "min-only-salary": { ...details, salary: { min: 46000, currency: "EUR", unit: "YEAR" } },
  "unexpected-reply": { unexpected: 1 },
}

globalThis.fetch = Object.assign(
  async (_url: unknown, init?: RequestInit) => {
    const { name, arguments: args } = JSON.parse(String(init?.body)).params
    const payload = name === "get_job" ? (bySlug[args.slug] ?? details) : { total: args.limit, jobs: Array(args.limit).fill(posting) }
    return Response.json({ result: { content: [{ type: "text", text: JSON.stringify(payload) }] } })
  },
  { preconnect() {} },
)

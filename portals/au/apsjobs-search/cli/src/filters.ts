// The board's own filter values. It answers an unknown value with zero jobs
// instead of an error, so values are checked here before any request.

export const STATES: Record<string, string> = {
  ACT: "Australian Capital Territory",
  NSW: "New South Wales",
  NT: "Northern Territory",
  QLD: "Queensland",
  SA: "South Australia",
  TAS: "Tasmania",
  VIC: "Victoria",
  WA: "Western Australia",
  International: "Overseas",
}

export const CATEGORIES = [
  "Accounting, Finance", "Administration", "Agriculture, Horticulture", "Apprenticeship, Traineeship",
  "Arts, Culture", "Communication", "Customer service, Call centre", "Data", "Economics, Statistics",
  "Education, Training", "Evaluation, Audit", "Graduate", "Grant Management", "Human Resources (HR) and People",
  "Info/Comm Tech (ICT)", "Information Management, Library", "Intelligence", "International", "Legal",
  "Media Marketing", "Medical, Health Sciences", "Organisation Leadership", "Other Management",
  "Parliamentary Officer", "Policy", "Procurement, Contract Management", "Programme Management",
  "Project Management", "Property Management/Maintenance", "Regulation", "Research",
  "Science, Engineering, Technical", "Security", "Social Sciences, Social Services",
  "Sport, Recreation, Tourism", "Trades Related", "Transport, Logistics", "Workplace Relations",
]

const LEVELS: Record<string, string> = {
  APS1: "APS Level 1", APS2: "APS Level 2", APS3: "APS Level 3",
  APS4: "APS Level 4", APS5: "APS Level 5", APS6: "APS Level 6",
  EL1: "Executive Level 1", EL2: "Executive Level 2",
  SES1: "Senior Executive Service Band 1", SES2: "Senior Executive Service Band 2", SES3: "Senior Executive Service Band 3",
}

export function parseState(input: string): string {
  const wanted = input.trim().toLowerCase()
  const match = Object.entries(STATES).find(([code, name]) => code.toLowerCase() === wanted || name.toLowerCase() === wanted)
  if (!match) {
    throw new Error(`--location takes a state or territory (${Object.keys(STATES).join(", ")}), got "${input}". Put a city in --query instead`)
  }
  return match[0]
}

/** A category's full name, or any part of it that fits only one category, such as "ict". */
export function parseCategory(input: string): string {
  const wanted = input.trim().toLowerCase()
  const exact = CATEGORIES.find((c) => c.toLowerCase() === wanted)
  if (exact) return exact
  const partial = wanted ? CATEGORIES.filter((c) => c.toLowerCase().includes(wanted)) : []
  if (partial.length === 1) return partial[0]
  throw new Error(`--category "${input}" matches ${partial.length ? "several categories" : "no category"}: ${(partial.length ? partial : CATEGORIES).join(" | ")}`)
}

/** "aps4,aps5" to the board's classification names. */
export function parseLevels(input: string): string[] {
  return input.split(",").map((part) => {
    const code = part.replace(/\s+/g, "").toUpperCase()
    if (!Object.hasOwn(LEVELS, code)) throw new Error(`--level takes ${Object.keys(LEVELS).join(", ")}, got "${part}"`)
    return LEVELS[code]
  })
}

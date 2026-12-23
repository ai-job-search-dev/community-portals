import { CLIError } from './helpers.js'

/**
 * RoleWeek searches by area: a city and the towns within about 50 miles, not by state or country. These are its areas and
 * the states or provinces each one reaches into (https://roleweek.com/llms.txt, December 22, 2026). The table answers a
 * state or a country with the areas in it, and keeps "Portland, ME" from coming back as Portland, Oregon. An area RoleWeek
 * adds later works by its name without a line here.
 */
const AREAS: Record<string, string> = {
  'Seattle': 'WA', 'San Francisco Bay Area': 'CA', 'New York': 'NY NJ CT', 'Chicago': 'IL IN WI', 'Toronto': 'ON', 'Boston': 'MA NH RI',
  'Los Angeles': 'CA', 'Vancouver': 'BC', 'Washington DC': 'DC VA MD', 'Dallas-Fort Worth': 'TX', 'Denver-Boulder': 'CO', 'Austin': 'TX',
  'Atlanta': 'GA', 'Phoenix': 'AZ', 'Philadelphia': 'PA NJ DE', 'Minneapolis-St. Paul': 'MN WI', 'San Diego': 'CA', 'Raleigh-Durham': 'NC',
  'Detroit': 'MI', 'Houston': 'TX', 'Charlotte': 'NC SC', 'St. Louis': 'MO IL', 'Huntsville': 'AL', 'Tampa': 'FL', 'Salt Lake City': 'UT',
  'Montreal': 'QC', 'Colorado Springs': 'CO', 'Portland': 'OR WA', 'Miami': 'FL', 'Boise': 'ID', 'Columbus': 'OH', 'Pittsburgh': 'PA',
  'Hampton Roads': 'VA', 'Nashville': 'TN', 'Dayton': 'OH',
}
const REGIONS = new Map(Object.entries({
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB', 'newfoundland and labrador': 'NL', 'nova scotia': 'NS',
  ontario: 'ON', 'prince edward island': 'PE', quebec: 'QC', saskatchewan: 'SK',
}))
const CODES = new Set(REGIONS.values())
const CANADA = 'ON BC QC AB MB NB NL NS PE SK'
const COUNTRIES = /^(?:us|u\.s\.|usa|u\.s\.a\.|united states(?: of america)?|canada|north america)$/i
/** Also the name of a city or a common short form of one, which is what a person means by it: "New York", "LA", "DC". */
const CITY_FIRST = new Set(['new york', 'ny', 'la', 'dc', 'sd'])

export interface Place { city: string; region: string | null }

function areasIn(codes: string): string[] {
  const wanted = codes.split(' ')
  return Object.keys(AREAS).filter(area => (AREAS[area] ?? '').split(' ').some(code => wanted.includes(code)))
}
function regionCode(value: string): string | null {
  const plain = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const code = value.toUpperCase()
  return REGIONS.get(plain) ?? (CODES.has(code) ? code : null)
}
const ALSO = '"remote" (open to people anywhere in the US or Canada) and "elsewhere" (US and Canada outside the areas) work too'

/** What a `--location` asks for: "Austin, TX" is the city Austin, to be found in TX. A state or a country is refused with its areas. */
export function place(input: string): Place {
  const parts = input.replace(/\bD\.\s?C\b\.?/i, 'DC').split(',').map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  let country: string | null = null
  while (parts.length && COUNTRIES.test(parts.at(-1) ?? '')) country = parts.pop() ?? null
  const last = parts.at(-1)
  if (last === undefined) {
    const canada = /canada/i.test(country ?? '')
    throw new CLIError(`RoleWeek has no country filter: ${canada ? `its areas in Canada are ${areasIn(CANADA).join(', ')}` : 'leave --location out for the US and Canada together'}. ${ALSO}.`, 'UNKNOWN_PLACE')
  }
  if (parts.length === 1) {
    const code = CITY_FIRST.has(last.toLowerCase()) ? null : regionCode(last)
    if (code) throw new CLIError(`RoleWeek searches by city area, not by state: ${inRegion(code)}. ${ALSO}.`, 'UNKNOWN_PLACE')
    return { city: last, region: null }
  }
  const region = regionCode(last)
  if (region === 'DC') return { city: 'Washington DC', region }
  return region ? { city: parts.slice(0, -1).join(' '), region } : { city: parts.join(' '), region: null }
}
function inRegion(code: string): string {
  const areas = areasIn(code)
  return areas.length ? `in ${code} it has ${areas.join(', ')}${code === 'WA' ? ' (the capital is "Washington DC")' : ''}` : `it has no area in ${code}`
}

/** RoleWeek knows no area of that name. */
export function unknownPlace(at: Place): CLIError {
  const where = at.region ? inRegion(at.region) : `its areas are ${Object.keys(AREAS).join(', ')}`
  return new CLIError(`RoleWeek has no area called "${at.city}": ${where}. ${ALSO}.`, 'UNKNOWN_PLACE')
}
/** Refuse an area in another state than the one asked for. */
export function checkRegion(at: Place, area: string): void {
  const codes = Object.hasOwn(AREAS, area) ? (AREAS[area] ?? '').split(' ') : []
  if (at.region && codes.length && !codes.includes(at.region)) {
    throw new CLIError(`RoleWeek's ${area} area is in ${codes.join(', ')}: ${inRegion(at.region)}. ${ALSO}.`, 'UNKNOWN_PLACE')
  }
}

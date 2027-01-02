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

type Country = 'the US' | 'Canada'
export interface Place { city: string; region: string | null; country: Country | null }

function areasIn(codes: string): string[] {
  const wanted = codes.split(' ')
  return Object.keys(AREAS).filter(area => (AREAS[area] ?? '').split(' ').some(code => wanted.includes(code)))
}
function regionCode(value: string): string | null {
  const plain = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const code = value.toUpperCase()
  return REGIONS.get(plain) ?? (CODES.has(code) ? code : null)
}
function countryOf(code: string): Country {
  return CANADA.split(' ').includes(code) ? 'Canada' : 'the US'
}
const ALSO = '"remote" (open to people anywhere in the US or Canada) and "elsewhere" (US and Canada outside the areas) work too'

/**
 * What a `--location` asks for: "Austin, TX, USA" is the city Austin, to be found in TX and in the US. A state or a country alone is
 * refused with its areas, and so is a state that is not in the country named with it. "North America", or both countries, limits nothing.
 */
export function place(input: string): Place {
  const parts = input.replace(/\bD\.\s?C\b\.?/i, 'DC').split(',').map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const countries = new Set<Country>()
  while (parts.length && COUNTRIES.test(parts.at(-1) ?? '')) {
    const named = parts.pop() ?? ''
    if (!/^north/i.test(named)) countries.add(/^canada$/i.test(named) ? 'Canada' : 'the US')
  }
  // "Toronto, ON, CA", the form of a posting's own location: behind a province, CA is Canada's code and not California's
  if (parts.length > 2 && parts.at(-1)?.toUpperCase() === 'CA' && CANADA.split(' ').includes(regionCode(parts.at(-2) ?? '') ?? '')) {
    parts.pop()
    countries.add('Canada')
  }
  const [country = null] = countries.size === 1 ? countries : []
  const last = parts.at(-1)
  if (last === undefined) {
    throw new CLIError(`RoleWeek has no country filter: ${country === 'Canada' ? inCountry(country) : 'leave --location out for the US and Canada together'}. ${ALSO}.`, 'UNKNOWN_PLACE')
  }
  if (parts.length === 1) {
    const code = CITY_FIRST.has(last.toLowerCase()) ? null : regionCode(last)
    if (code) throw new CLIError(`RoleWeek searches by city area, not by state: ${inRegion(code)}. ${ALSO}.`, 'UNKNOWN_PLACE')
    return { city: last, region: null, country }
  }
  const region = regionCode(last)
  if (region && country && countryOf(region) !== country) {
    throw new CLIError(`RoleWeek was not asked, because ${region} is in ${countryOf(region)} and not in ${country}: ${inRegion(region)}, and ${inCountry(country)}. ${ALSO}.`, 'UNKNOWN_PLACE')
  }
  if (region === 'DC') return { city: 'Washington DC', region, country }
  return region ? { city: parts.slice(0, -1).join(' '), region, country } : { city: parts.join(' '), region: null, country }
}
function inRegion(code: string): string {
  const areas = areasIn(code)
  return areas.length ? `in ${code} it has ${areas.join(', ')}${code === 'WA' ? ' (the US capital is "Washington DC")' : ''}` : `it has no area in ${code}`
}
function inCountry(country: Country): string {
  return `its areas in ${country} are ${Object.keys(AREAS).filter(area => countryOf((AREAS[area] ?? '').slice(0, 2)) === country).join(', ')}`
}

/** RoleWeek knows no area of that name. */
export function unknownPlace(at: Place): CLIError {
  const where = at.region ? inRegion(at.region) : at.country ? inCountry(at.country) : `its areas are ${Object.keys(AREAS).join(', ')}`
  return new CLIError(`RoleWeek has no area called "${at.city}": ${where}. ${ALSO}.`, 'UNKNOWN_PLACE')
}
/** Refuse an area in another state or country than the one asked for, and a state or a country the answer was not held to. */
export function checkRegion(at: Place, area: string): void {
  if ((at.region || at.country) && (area === 'remote' || area === 'elsewhere')) {
    throw new CLIError(`RoleWeek has no state or country filter: "${area}" covers the US and Canada together. Ask for "${area}" alone; the location of a role names its country where the employer does.`, 'UNKNOWN_PLACE')
  }
  const codes = Object.hasOwn(AREAS, area) ? (AREAS[area] ?? '').split(' ') : []
  // "Toronto, CA" names no province, but an area of Canada answers to it: CA was the country. Not for "Ontario, CA", a city in California
  if (at.region === 'CA' && !regionCode(at.city) && codes[0] && countryOf(codes[0]) === 'Canada') return
  if (at.region && codes.length && !codes.includes(at.region)) {
    throw new CLIError(`RoleWeek's ${area} area is in ${codes.join(', ')}: ${inRegion(at.region)}. ${ALSO}.`, 'UNKNOWN_PLACE')
  }
  if (at.country && codes[0] && countryOf(codes[0]) !== at.country) {
    throw new CLIError(`RoleWeek's ${area} area is in ${codes.join(', ')}, not in ${at.country}: ${inCountry(at.country)}. ${ALSO}.`, 'UNKNOWN_PLACE')
  }
}

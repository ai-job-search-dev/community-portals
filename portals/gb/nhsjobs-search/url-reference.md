# NHS Jobs - URL reference

Checked 2026-12-12. Host contacted: `https://www.jobs.nhs.uk` only (the feed's advert links
point at `https://beta.jobs.nhs.uk`, which the CLI rewrites to `www`; `detail` also accepts
`jobs.nhs.uk` / `beta.jobs.nhs.uk` URLs as input but always fetches from `www`).

## Search feed

`GET https://www.jobs.nhs.uk/api/v1/search_xml`

Documented in NHSBSA's *Self-Serve Job Adverts API* (V1.07, May 2026). No key. Returns
`application/xml`.

| Param | CLI flag | Feed values / notes (CLI values: see SKILL.md) |
|---|---|---|
| `keyword` | `--query` | Free text. Words OR-matched, quotes ignored. |
| `location` | `--location` | Place name or postcode. |
| `distance` | `--distance` | Miles around `location`. |
| `publishedFrom` | `--jobage` | `YYYY-MM-DD`; the CLI sends today minus N days (UTC). |
| `payBandFilter` | `--band` | `BAND_2` … `BAND_7`, `BAND_8A` … `BAND_8D`, `BAND_9`, `CONSULTANT`, `DOCTOR_OTHER`, `FOUNDATION_DOCTOR`, `SPECIALIST`, `SPECIALTY_DOCTOR`, `SPECIALTY_REGISTRAR`, `VERY_SENIOR_MANAGER` |
| `staffGroup` | `--staff-group` | `ADMINISTRATIVE_AND_CLERICAL`, `ALLIED_HEALTH_PROF`, `CLINICAL_SERVICES`, `ESTATES_AND_ANCILLARY`, `HEALTHCARE_SCIENTISTS`, `MEDICAL_AND_DENTAL`, `NURSING_AND_MIDWIFERY_REGD`, `PROF_SCIENTIFIC_AND_TECHNICAL`, `STUDENTS` |
| `contractType` | `--contract` | `Apprenticeship`, `Bank`, `Fixed-Term`, `Honorary`, `Locum`, `NHS Reservist`, `Permanent`, `Secondment`, `Training`, `Voluntary` |
| `workingPattern` | `--pattern` | `annualised-hours`, `compressed-hours`, `flexible-working`, `full-time`, `job-share`, `part-time`, `remote-working`, `term-time-hours` |
| `sort` | `--sort` | `publicationDateDesc` (newest), `closingDate`, `salaryDesc`, `salaryAsc`, `distance` |
| `page` | `--page` | 1-indexed. |
| `limit` | - | Page size; the CLI always sends `20` (`--limit` caps client-side). Max 100. |

The filter value lists are the option values of the NHS Jobs search form
(`/candidate/search/results`, 2026-12-12). An unknown value makes the feed return **0
results** (it is not ignored); the CLI rejects unknown values before sending.

### Response

```xml
<nhsJobs>
  <vacancyDetails>
    <id>5785761</id>                      <!-- numeric vacancy id -> vacancyId -->
    <reference>C9201-26-00134</reference> <!-- advert reference -> id -->
    <title>…</title>
    <description>…</description>          <!-- ~150-character snippet -> summary -->
    <employer>…</employer>                <!-- -> company -->
    <type>Permanent</type>                <!-- -> contractType -->
    <salary>£25272.00</salary>
    <closeDate>2026-12-29</closeDate>
    <postDate>2026-12-11T14:05:31.097491757</postDate>
    <url>https://beta.jobs.nhs.uk/candidate/jobadvert/C9201-26-00134</url>
    <locations><location>Liskeard, PL14 3XD</location></locations>
  </vacancyDetails>
  …
  <totalPages>12</totalPages>
  <totalResults>34</totalResults>
</nhsJobs>
```

## Advert page

`GET https://www.jobs.nhs.uk/candidate/jobadvert/<reference>` - server-rendered HTML, 404
for an unknown reference. The page repeats its sections for mobile; the parser uses the
first copy.

| Field | Anchor |
|---|---|
| title | `id="heading"` |
| employer | `id="employer_name"` |
| closing date | `id="closing_date"` ("The closing date is 29 December 2026") |
| posted, pay scheme, band, salary, contract, working pattern, reference | the "Details" list: an `<h3>` label followed by a `<p>` value |
| location | `id="employer_town"`, `id="employer_county"`, `id="employer_postcode"` |
| job summary | `id="job_overview"` |
| main duties | `id="job_description"` |
| about us | `id="about_organisation"` |
| responsibilities | `id="job_description_large"` |
| person specification | the `<h2>Person Specification</h2>` block (h3 categories, h4 essential/desirable, `<li>` items) |
| apply link | first `<a id="apply…" href=…>` (e.g. `apply-ats-direct`) |

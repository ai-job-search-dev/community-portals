---
name: arbeitsagentur-search
version: 1.0.0
description: >
  Use this skill when the user wants to search for jobs in Germany on the
  Bundesagentur für Arbeit Jobsuche (arbeitsagentur.de, Germany's public
  employment service and largest job board), or look up a posting from it by
  its reference number. Covers all sectors, apprenticeships and internships,
  searchable by German city or postcode with a radius. Trigger phrases: jobs in
  Germany, German job search, Arbeitsagentur, Jobbörse, Jobsuche, Bundesagentur
  für Arbeit, Stellenangebote, Stellensuche, Jobs in Berlin, Jobs in Hamburg,
  Jobs in München, Jobs in Köln, Ausbildungsplatz, Praktikum, Teilzeit,
  Vollzeit, Minijob, ohne Zeitarbeit, Referenznummer, Stelle suchen.
context: fork
enabled: false  # The BA's terms restrict automated access - ships opt-in; read "Before you enable it" below before setting true
allowed-tools: Bash(bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts *)
---

# Arbeitsagentur-Search Skill

Searches the **Jobsuche of the Bundesagentur für Arbeit (BA)**, the job board
of Germany's public employment service at
[arbeitsagentur.de/jobsuche](https://www.arbeitsagentur.de/jobsuche). It lists
postings employers register with the BA plus postings from partner boards, for
every sector and region, including apprenticeships (Ausbildung) and internships.
No account needed. Results are mostly in German.

## ⚠️ Before you enable it

This portal ships with `enabled: false`. The BA's terms of use
([Nutzungsbedingungen](https://www.arbeitsagentur.de/nutzungsbedingungen),
section 2a paragraph 3, last changed 10.11.2026, quoted 01.12.2026) say:

> Aktivitäten, die nicht dem vorgesehenen Nutzen des Portals und der Apps
> dienen und zu einer hohen Belastung der Infrastruktur führen können, sind zu
> unterlassen. Es ist insbesondere nicht zulässig: Robots, Webspider oder
> ähnliche Technologien einzusetzen; unautorisiert Kommunikations- bzw.
> Programmierschnittstellen einzurichten oder zu nutzen und so Inhalte des
> Portals oder der Apps zum Zweck der Datensammlung und -auswertung auszulesen
> […]

The CLI uses the JSON interface the BA's own web app calls. The BA does not
document it or grant permission to use it from other clients, so using this
skill falls under that clause. If you set `enabled: true`:

- **Personal use only**: your own job search, a handful of searches per session.
- **Keep volume low**: no crawling, no scheduled bulk runs, no commercial use.
- **Your responsibility**: section 4 of the same terms lets the BA block access
  in case of misuse.

## Commands

### Search

```bash
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts search [flags]
```

Query syntax: double quotes inside the argument make an exact phrase, word order included; no OR (the word "OR" is searched as a term).

Needs `--query` and/or `--location`.

| Flag | Meaning |
|------|---------|
| `--query`, `-q <text>` | Keywords: job title or skill, e.g. `Pflegefachkraft`, `"Data Engineer"` |
| `--location`, `-l <text>` | German city or postcode, e.g. `Hamburg`, `80331`. An unknown place exits 1 with `LOCATION_NOT_FOUND` |
| `--radius`, `-r <km>` | Radius around the location, 0-200 (BA default 25) |
| `--jobage <days>` | Posted within N days; postings without a date are left out. The BA itself only filters by 0/1/7/14/28 days: for those values it is one request and `total` is the BA's. Any other value is trimmed by date in the CLI (past 28 days the BA filters nothing at all), which reads up to 4 API pages (100 postings) to fill the page; `--page` then counts trimmed pages, and `total` is `null` unless every API page was read |
| `--worktime <kind>` | `full`, `part`, `shift`, `minijob` |
| `--type <kind>` | `job`, `apprenticeship`, `internship`, `self-employed` |
| `--no-temp-agency` | Exclude temporary staffing agencies (Zeitarbeit) |
| `--page <n>` | 1-indexed page, 25 results per page |
| `--limit`, `-n <n>` | Cap results emitted (client-side) |
| `--format <fmt>` | `json` (default), `table`, `plain` |

Remote work: the BA interface has no working remote filter (its home-office
parameters are rejected or ignored), so each result carries `remotePossible` instead. Filter on that,
or add "remote" or "Homeoffice" to the query.

### Detail

```bash
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts detail <id|url> [--format json|plain]
```

Takes the `id` from search (the BA reference number, e.g. `10001-1003552327-S`)
or a `https://www.arbeitsagentur.de/jobsuche/jobdetail/<id>` URL. Returns the
full description (Markdown text), working time, contract type, salary range
where the employer gave one, start date and publication date.

**Partner-board postings** (`externalUrl` set) have only a short excerpt at the
BA; the full text is on the partner's site. The CLI names that link and never
fetches it. For `/apply`, treat it as any external posting URL.

## Examples

```bash
# Data engineering jobs in Hamburg from the last week
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts search -q "Data Engineer" -l Hamburg --jobage 7 --format table

# Part-time nursing jobs within 30 km of Munich city centre
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts search -q Pflegefachkraft -l 80331 -r 30 --worktime part --format table

# Apprenticeships in Leipzig
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts search -q Elektroniker --type apprenticeship -l Leipzig --format table

# Project management in Cologne, no staffing agencies
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts search -q Projektmanager -l Köln --no-temp-agency --format plain

# Full posting
bun run .agents/skills/arbeitsagentur-search/cli/src/cli.ts detail 10001-1003552327-S --format plain
```

## Output

| Format | Use |
|--------|-----|
| `json` | `{ "meta": { count, page, pageSize, total }, "results": [...] }`. Each result has `id`, `title`, `company`, `location`, `date`, `url`, plus `firstPublished`, `startDate`, `workTime`, `contract`, `salaryMin`, `salaryMax`, `remotePossible`, `offerType`, `externalUrl`. Missing values are `null`. `total` is the BA's hit count for the whole query, or `null` when the CLI trimmed by `--jobage` and did not read every page. A trimmed search adds `fetchedBeforeAgeFilter` (postings read from the API), `undatedDropped` (left out for having no date) and `exhaustive` (`true` when every API page was read, so `total` is exact) |
| `table` | One line per posting: id, title, company, location, date |
| `plain` | A few lines per posting, with salary, contract and partner link where present |

Errors go to stderr as `{"error": "...", "code": "..."}` with exit code 1.

## Notes

- `date` is the start of the current publication period; `firstPublished` is when the posting first appeared. Reposted jobs have an older `firstPublished`.
- `salaryMin`/`salaryMax` are the employer's own range. The BA states neither gross/net nor the period (year, month, hour); read the description before quoting one.
- `location` shows the first workplace and counts the rest (`Düsseldorf (+9 more)`). A search can match a posting through one of its other workplaces.
- Titles keep the German gender suffix (`(m/w/d)`); copy it as is into cover letter subjects.
- The CLI talks only to `https://rest.arbeitsagentur.de` and follows no redirects. Endpoint details: `url-reference.md`.

# Bundesagentur für Arbeit Jobsuche - URL Reference

JSON interface behind [www.arbeitsagentur.de/jobsuche](https://www.arbeitsagentur.de/jobsuche).
Not officially documented by the BA; community documentation:
[bundesAPI/jobsuche-api](https://github.com/bundesAPI/jobsuche-api). Everything
below was verified live on 2026-12-01.

> Ships `enabled: false`: the BA's terms (2a Abs. 3, as of 10.11.2026) forbid
> robots and unauthorised use of programming interfaces. See SKILL.md.

## Access

| | |
|---|---|
| Host | `https://rest.arbeitsagentur.de` |
| Header | `X-API-Key: jobboerse-jobsuche` (fixed public client id of the BA web app, not a personal credential) |
| User-Agent | `Mozilla/5.0 (compatible; arbeitsagentur-search-cli/1.0)` - accepted |
| Auth | none |
| robots.txt | `rest.arbeitsagentur.de/robots.txt` answered 403 when checked (2026-12-01), so its content, if any, could not be read. `www.arbeitsagentur.de/robots.txt`: `User-agent: *` / `Disallow:` / `Allow: /`. The CLI never requests `www`. |

## Search

```
GET /jobboerse/jobsuche-service/pc/v6/jobs
```

`pc/v4/jobs` and `pc/v4/app/jobs` answer 403 (retired); use v6.

| Param | Meaning | Values seen working |
|-------|---------|---------------------|
| `was` | Keywords | `Data Engineer`; `"data engineer"` (phrase, word order counts) |
| `wo` | Place | city (`Hamburg`, `München`) or postcode (`20095`) |
| `umkreis` | Radius km around `wo` | 0-200 (201 → HTTP 400); default 25 |
| `veroeffentlichtseit` | Published within N days | **only 0, 1, 7, 14, 28**; any other value is silently ignored (full result set) |
| `arbeitszeit` | Working time | `vz` full, `tz` part, `snw` shift/night/weekend, `mj` minijob; `;`-separated for several. `ho` returns 0 |
| `angebotsart` | Offer type | `1` job, `2` self-employment, `4` apprenticeship/dual study, `34` internship/trainee |
| `zeitarbeit` | Staffing agencies | `false` excludes them |
| `page` | Page, 1-indexed | `0` → error |
| `size` | Page size | up to 100 accepted; the CLI uses 25 |

No working remote filter: `homeoffice=true` answers HTTP 400, `homeofficemoeglich=true` and unknown parameters are silently ignored (same total as without), `arbeitszeit=ho` returns 0.

Query syntax check (2026-12-01, totals the API reported for `was=` with no `wo`):

| `was` | total |
|---|---|
| `data engineer` | 900 |
| `"data engineer"` | 345 |
| `'data engineer'` | 900 |
| `"engineer data"` | 20 |
| `data OR engineer` | 202 (narrower than bare: `OR` is a search term, not an operator) |

Response:

```
{
  "ergebnisliste": [ { ... posting ... } ],
  "maxErgebnisse": 94,            // total hits for the query
  "page": 1, "size": 25,
  "woOutput": { "bereinigterOrt": "Hamburg", "suchmodus": "UMKREISSUCHE", "koordinaten": [...] },
  "facetten": { ... counts per filter value ... }
}
```

`woOutput.suchmodus == "UNGUELTIG"` means the place was not recognised (and `maxErgebnisse` is 0).

Posting fields used:

| Field | Maps to |
|-------|---------|
| `referenznummer` | `id` (e.g. `10001-1003552327-S`; partner ids may contain `_`, `.` and doubled hyphens: `12951-42498840-1da2-4bfa--S`) |
| `stellenangebotsTitel` | `title` |
| `firma` | `company` |
| `stellenlokationen[].adresse.{plz,ort,land}` | `location` |
| `veroeffentlichungszeitraum.von` | `date` |
| `datumErsteVeroeffentlichung` | `firstPublished` |
| `eintrittszeitraum.von` | `startDate` |
| `arbeitszeitVollzeit`, `arbeitszeitTeilzeit*`, `arbeitszeitSchichtNachtWochenende`, `istGeringfuegigeBeschaeftigung` | `workTime` |
| `vertragsdauer` (`UNBEFRISTET` / `BEFRISTET`) | `contract` |
| `gehaltsspanneVon`, `gehaltsspanneBis` | `salaryMin`, `salaryMax` |
| `homeofficemoeglich` | `remotePossible` |
| `stellenangebotsart` | `offerType` |
| `externeURL` | `externalUrl` (partner board, never fetched) |

## Detail

```
GET /jobboerse/jobsuche-service/pc/v4/jobdetails/<base64(referenznummer)>
```

Standard base64 of the reference number (`10001-1003552327-S` → `MTAwMDEtMTAwMzU1MjMyNy1T`),
percent-encoded as one path segment: base64 can contain `+`, `/` and `=`, and a raw `/`
would split the path (the CLI uses `encodeURIComponent`).
v2/v3/v5/v6 detail paths answer 403. Unknown or expired reference → 404.

Same fields as search, plus:

| Field | Meaning |
|-------|---------|
| `stellenangebotsBeschreibung` | Full description, **Markdown** (headings, `-` lists, `**bold**`, links). May contain inline HTML or entities; the CLI removes hidden markup and tags |
| `istArbeitnehmerUeberlassung` | Temporary staffing agency → `temporaryAgency` |
| `allianzpartnerName`, `allianzpartnerUrl` | Partner board name → `partner` |

For partner-board postings (`externeURL` set) the description is a short excerpt.

## Public page

`https://www.arbeitsagentur.de/jobsuche/jobdetail/<referenznummer>` (percent-encoded) - used for
the `url` field and accepted as `detail` input; the CLI never fetches it.

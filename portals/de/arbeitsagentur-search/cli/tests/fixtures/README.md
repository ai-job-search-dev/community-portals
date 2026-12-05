# Fixtures

Responses captured from the live BA API on 2026-12-01 with this CLI's request
headers (`User-Agent: Mozilla/5.0 (compatible; arbeitsagentur-search-cli/1.0)`,
`X-API-Key: jobboerse-jobsuche`), then trimmed. Field values are unmodified;
only whole entries, facet counts and the end of one description were removed.
They contain company postings only, no personal data.

| File | Request | Trimmed |
|------|---------|---------|
| `search-hamburg.json` | `GET /jobboerse/jobsuche-service/pc/v6/jobs?was=Data%20Engineer&wo=Hamburg&page=1&size=25` (raw SHA-256 `2acdfaa7a8ec02142cf93a185ddeac31d4ebad593a77cee18bb3db39f351e6b7`) | Kept 4 of 25 postings, chosen for coverage: a plain BA posting (`10001-1003552327-S`), a partner-board posting with `externeURL` (`13644-313923-S`), one with a salary range (`10001-1004076906-S`) and a reference number with a doubled hyphen (`12951-42498840-1da2-4bfa--S`). `facetten` removed. `maxErgebnisse` (94), `woOutput` kept |
| `detail-pta-excerpt.json` | `GET /jobboerse/jobsuche-service/pc/v4/jobdetails/MTAwMDEtMTAwNDA3NjkwNi1T` (`10001-1004076906-S`; raw SHA-256 `42955dc30bc2ebce1067a2eec3e461e9c4350ea0e160c962cda1472d96bacf9a`) | `stellenangebotsBeschreibung` cut before its `### Ihr Profil` heading (drops the requirements and the company's application e-mail); all other fields as received |
| `detail-external.json` | `GET /jobboerse/jobsuche-service/pc/v4/jobdetails/MTM2NDQtMzEzOTIzLVM%3D` (`13644-313923-S`; raw SHA-256 `85a83908283310b654062871b4512c69ef6174156bdb9edf5945d724c90a4954`) | none |

The tests serve these files over loopback HTTP; a preload lets only the
expected `rest.arbeitsagentur.de` paths through to that server. No test
regenerates a fixture or contacts the BA.

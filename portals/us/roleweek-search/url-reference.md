# RoleWeek addresses and answer forms

Checked against the live site on December 23, 2026. The CLI can ask two addresses of
`https://roleweek.com`; the code refuses every other one.

| What | Request | What the CLI reads |
|---|---|---|
| Search | `POST /api/mcp?src=mcp-ai-job-search` | The answer of `search_jobs`, a tool of RoleWeek's public connector for AI assistants (listed in [llms.txt](https://roleweek.com/llms.txt)) |
| Role | `GET /job/<id>/` | The page's `JobPosting` JSON-LD, else its own role block |

## Search

JSON-RPC 2.0 over HTTP. No session, sign-in or key; the only headers are
`Content-Type`, `Accept` and `User-Agent`. `src` names this portal, and the answer's links
to roleweek.com carry the same word as `utm_source`.

```json
{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "search_jobs", "arguments": {
  "query": "go", "metro": "Seattle", "role_family": "backend", "seniority": ["entry", "mid"],
  "work_mode": "hybrid", "posted_within_days": 3, "limit": 20}}}
```

| Argument | Flag | Values |
|---|---|---|
| `query` | `--query` | Up to 200 characters; every word must match |
| `metro` | `--location` | An area, a town in one, `remote` or `elsewhere`. The CLI sends `Austin` for `Austin, TX, USA` and checks the state and the country against the area that answered |
| `role_family` | `--role` | The 12 role types of `SKILL.md` |
| `seniority` | `--level` | A list of the 7 levels |
| `work_mode` | `--mode` | `remote`, `hybrid`, `onsite` |
| `posted_within_days` | `--jobage` | 1 to 7. The flag takes any whole number from 1; the CLI sends 7 for a larger one, which is all RoleWeek keeps |
| `limit` | `--limit` | 1 to 25; there is no page or offset argument |

The answer is `result.content[0].text`, one text in Markdown:

```text
**1,204 roles** on RoleWeek: the Seattle area, matching "go", posted in the last 7 days. Showing 5, best match first. Data updated Dec 23, 2026, 03:42 UTC.

1. [Title](https://roleweek.com/job/<id>/?utm_source=mcp-ai-job-search) · **Employer** · Seattle, WA · Hybrid · Mid level · $150K–$190K/yr · posted Dec 22 (3h ago) · No account needed
2. ...
```

- The place in the first line is `the <name> area`, `remote (US/Canada)` or `elsewhere in
  the US and Canada`; without a place it is missing.
- Place, work mode, level and pay stand in a row only when RoleWeek has them, always in
  this order. `No account needed` stands last where RoleWeek checked the employer's form.
- Special characters inside a title, an employer or a place come with a backslash, so
  a plain `]` or `**` ends the field.
- A line `**Note:** ...` is RoleWeek's own word on an employer it does not list.
- No match is `**0 roles** on RoleWeek: ...` with no rows.
- A refusal has `result.isError: true` and says why; `RoleWeek does not cover '<place>'
  yet.` becomes `UNKNOWN_PLACE`.

About 60 requests a minute are answered; after that 429 with `Retry-After`. The answer is
not compressed: 20 roles are about 6 KB.

## Role

| Answer | Meaning |
|---|---|
| 200 with `<script type="application/ld+json">` holding a `JobPosting` | An open role: `title`, `hiringOrganization` (`name`, `sameAs`), `jobLocation`, `jobLocationType`, `applicantLocationRequirements`, `datePosted`, `employmentType`, `baseSalary`, `experienceRequirements`, `description` |
| 200 without a `JobPosting` | An open role that RoleWeek does not mark up, about 3 in 100. The CLI reads `article.p-role`: `h1.p-title`, `.p-co`, `.p-where`, `.p-time`, `dl.p-facts` and `.p-desc` |
| 200 with `data-life="closed"` on `#app` | The role has closed: `CLOSED` |
| 301 to another `/job/<id>/` | The role's address changed; the CLI follows at most 3 |
| 404 or 410 | No such page any more: `NOT_FOUND` |

`datePosted` is the employer's date, or the day RoleWeek found the role when that was
earlier or the employer gives none.

## What the CLI does not use

- RoleWeek's JSON and RSS feeds hold the 50 to 250 newest roles of one list and take no
  search words, so a search through them would miss most matches.
- `/data/`, `/directions/`, `/partner-jobs/`, `/job/*?apply=` and `/job/*?orig=`, which
  [robots.txt](https://roleweek.com/robots.txt) closes to all user agents.

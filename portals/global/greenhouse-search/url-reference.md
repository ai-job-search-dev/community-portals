# Greenhouse Job Board API Reference

## Public API endpoints used

All network calls target Greenhouse's documented public Job Board API on
`https://boards-api.greenhouse.io` (no authentication required for read endpoints):

- **List postings:** `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true`
  - Returns `{ "jobs": [ ... ] }` with `id`, `title`, `company_name`, `location.name`,
    `absolute_url`, `first_published`, `updated_at`, `requisition_id`, `language`,
    `application_deadline`, and `departments` (included when `content=true` is passed).
  - The API returns the company's active job list without server-side keyword filtering;
    `--query`, `--location`, `--department`, `--jobage`, and `--limit` filter client-side.
- **Job detail:** `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{id}`
  - Returns the full posting metadata plus `content` (HTML-encoded job description),
    `departments`, and `offices`.

## Supported posting URL formats for `detail`

The `detail` command parses the board token and numeric job ID from:

- `https://job-boards.greenhouse.io/{board_token}/jobs/{id}`
- `https://job-boards.eu.greenhouse.io/{board_token}/jobs/{id}`
- `https://boards.greenhouse.io/{board_token}/jobs/{id}`
- `https://boards.eu.greenhouse.io/{board_token}/jobs/{id}`
- `{board_token}/{id}`
- `{id}` together with `--company {board_token}`

The CLI never fetches the HTML job page directly; it extracts `{board_token}` and `{id}`
and calls `https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{id}`.

## Terms, robots.txt, and host/path guard

- **API documentation & acceptable use (checked 2026-12-27):** Per Greenhouse's Job Board
  API documentation (`https://docs.greenhouse.io/job-board.html`) and API overview
  (`https://support.greenhouse.io/hc/en-us/articles/10568627186203-Greenhouse-API-overview`),
  read (`GET`) endpoints on `boards-api.greenhouse.io` are public without authentication,
  *"Requests may be rate limited for security and traffic reasons"*, and only `POST`
  (application submission) requires an API key. This CLI restricts itself to low-volume,
  read-only personal lookups and backs off on `429`/`5xx` responses.
- **robots.txt (checked 2026-12-27):** `https://boards-api.greenhouse.io/robots.txt` only
  disallows `/embed/`; all `/v1/boards/...` endpoints are allowed.
  `https://job-boards.greenhouse.io/robots.txt` has no active `Disallow` rules.
- **Host/path guard:** `isAllowedApiUrl()` restricts every outbound HTTP request (including
  manual redirect targets) to `https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs`
  (with optional `?content=true`) and
  `https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{id}` where `board_token`
  matches `^[a-zA-Z0-9_-]{1,100}$` and `id` matches `^[0-9]{1,20}$`.

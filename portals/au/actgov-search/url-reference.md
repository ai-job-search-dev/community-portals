# jobs.act.gov.au reference

Checked 2026-12-22.

| What | URL |
|---|---|
| All vacancies (RSS) | `https://www.jobs.act.gov.au/rss/subscribe?search_page_449671_submit_button=all` |
| One posting | `https://www.jobs.act.gov.au/jobs/<agency>/<permanent\|temporary>/<position>` |

`robots.txt` allows both, with `Crawl-delay: 20`. It disallows `/search`,
`/opportunities/find-an-opportunity` and `/archived-jobs`, so the CLI never uses the site's own search page.

## Feed

The feed held 165 items with no paging, and declares `<ttl>15</ttl>`. In each `<item>`:

- `title`: classification and pay, as `Information Technology Officer Class 1 -- $84,284 - $95,083`. This is not the job's name.
- `description`: `<job name> -- [<type>] -- Position no: ... -- Contact officer: ... -- Closing date: YYYY-MM-DD`
- `pubDate`: midnight Canberra time. Read the date as written; converting to UTC moves it back a day.
- `link`: the posting URL plus a `#<position>` fragment, which the CLI drops.

## Posting page

Everything sits in `<div id="main">`. The `<h2>` holds the job name, a `<br>`, then the employment type.
`Closes:` is an `<h3>`. Other fields are `<strong>Label:</strong> value<br>`. The description starts at
`<strong>Details:` and ends before `<div class="... position-documents">`.

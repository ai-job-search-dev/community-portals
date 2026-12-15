# Fixtures

Saved from the live NHS Jobs service on 2026-12-12, single requests with the CLI's own
user agent (`Mozilla/5.0 (compatible; nhsjobs-search-cli/1.0)`).

- `search.xml` - `GET /api/v1/search_xml?keyword=data%20analyst&location=Plymouth&distance=20&sort=publicationDateDesc&limit=3&page=1`,
  unmodified (three public vacancies).
- `advert-C9201-26-00134.html` - `GET /candidate/jobadvert/C9201-26-00134`, trimmed to the
  page's `<main>` element. The "Employer contact details" block (a named contact's email
  and phone number) was removed and replaced by an HTML comment marking the cut, and the
  form `_csrf` tokens were replaced with `REDACTED`; nothing else was changed.

Both are public job adverts. Refresh them if the markup changes and the parser tests fail.

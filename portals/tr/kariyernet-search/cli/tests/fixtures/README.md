# Fixtures

Both files are **synthetic**. Their markup structure (tags, classes, `data-test`
anchors, attribute names) was copied from a live Kariyer.net results page and posting
page on 2026-12-03; every company, title, id, date and sentence is invented.

Real posting text is deliberately not stored here: Kariyer.net's terms (Genel
Koşullar) forbid republishing site content elsewhere.

- `search-synthetic.html`: four result cards (three sponsored, one not) plus the
  pagination nav (pages 1-5).
- `detail-synthetic.html`: posting header, features, application count, the
  `isActive`/`closingDate`/`lastPublishDate` container, a description with lists and
  one `display:none` span, benefits and candidate criteria.

When the portal changes its markup, capture fresh pages, then replace the text again
before committing.

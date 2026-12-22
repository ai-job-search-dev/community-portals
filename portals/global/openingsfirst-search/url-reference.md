# OpeningsFirst public pages

Verified 5 December 2026 against live pages. These are the website's public HTML
pages, not a promised API.

| Page | Path | What the CLI reads |
|---|---|---|
| Country list | `/jobs/united-states`, `/jobs/india` | job rows + `ItemList` JSON-LD |
| City list | `/jobs/united-states/seattle-washington`, `/jobs/india/bengaluru` | same |
| Role / skill / level list | `/jobs/<country>[/<city>]/<slug>` e.g. `python`, `software-engineer`, `0-2-years-experience`, `paying-150k-plus` | same |
| Company | `/companies/<slug>` e.g. `/companies/jpmorgan-chase`; an unknown company redirects (302) to `/companies` | same |
| Job | `/job/<id>` redirects (301) to `/job/<id>/<slug>`; closed jobs answer 410 | `JobPosting` JSON-LD |

Slugs: lowercase, runs of non-alphanumerics become `-`, `+` becomes `plus`
(`c-plus-plus`), `&` becomes `and`. US cities carry their state
(`new-york-new-york`); Indian cities do not. The sitemap
(`/sitemap.xml`) lists every city and role page that exists.

Row markup (one per job, followed by a hidden quick-look row):

```html
<tr class="lr" data-ql="ql<ID>">
  <td class="c-role"><a href="/job/<ID>/<slug>">Title</a> <span class="c-sub">Seniority</span></td>
  <td class="c-co">Company</td><td class="c-loc">Location</td>
  <td class="c-pay r">$170k</td><td class="c-exp">1+ yrs</td>
  <td class="c-when r"><time title="posted 7 days ago">7d ago</time></td> ...
</tr>
<tr class="ql" hidden> ... <p class="ql-what">summary</p> <p class="ql-sk"><span>Skill</span>...</p> ...</tr>
```

`?page=N` is ignored by the site (no pagination), so the CLI never sends it.

// Synthetic pages that mirror the structure of Djinni's live markup (search
// page recaptured 2026-12-07, detail page checked the same day): the same class
// names, nesting and JSON-LD shape, with made-up postings instead of real
// third-party listing text.

export interface CardOpts {
  id: string;
  title: string;
  slug?: string;
  company?: string;
  location?: string;
  english?: string;
  salary?: string;
  tier?: string;
}

export function card(o: CardOpts): string {
  const pay = o.salary
    ? `<strong class="text-success text-nowrap small"><span class="text-success text-nowrap">
        ${o.salary}
      </span>
      </strong>`
    : o.tier
      ? `<span class="text-body-tertiary fw-medium"
          data-bs-toggle="tooltip"
          title="Рівень зарплати відносно інших вакансій: $ — нижче середнього, $$$$ — найвищий"
        >${o.tier}</span>`
      : "";
  return `<div id="job-item-${o.id}" class="job-item py-2 border-bottom">
    <div class="card-link fs-5 rounded-2 p-2 d-flex flex-column gap-2">
      <a href="/jobs/${o.id}-${o.slug ?? "test-role"}/"
        class="job_item__header-link d-flex flex-column gap-1 text-decoration-none"
      >
  <header class="row gx-2 align-items-start">
      <div class="col-auto">
<div id="" class="userpic-wrapper userpic-color_0 userpic_sm_2 is-company-logo userpic--logo" data-initials="A">
    <img class="userpic-image userpic-image_img" src="https://p.djinni.co/logo.jpg" loading="lazy" alt="" />
</div>
      </div>
    <div class="col d-flex flex-column justify-content-center" style="min-height: 48px;">
      <div class="d-flex align-items-baseline justify-content-between column-gap-2 mb-1">
        <h2 class="job-item__position fs-4 m-0">${o.title}</h2>
        <div class="fs-4 lh-1 flex-shrink-0">
          ${pay}
        </div>
      </div>
      <div class="d-flex flex-wrap align-items-center column-gap-1" style="min-height: 1.5em;">
        ${o.company !== undefined ? `<span class="fs-5 text-secondary fw-medium">${o.company}</span>` : ""}
        <span class="d-flex flex-wrap align-items-center column-gap-1"><span class="text-primary" data-bs-toggle="tooltip" title="Компанія має підтверджені найми">
  <svg class="bi bi-svg " aria-hidden="true" focusable="false"><use href="/static/icons/bootstrap-icons.svg#patch-check-fill"></use></svg>
  </span></span>
      </div>
    </div>
  </header>
      </a>
  <div class="d-flex flex-column gap-1">
  <div class="fw-medium text-gray-800 d-flex flex-wrap align-items-center column-gap-075 row-gap-1">
      <span class="d-inline-flex align-items-center gap-1 text-nowrap">
  <svg class="bi bi-svg text-secondary" aria-hidden="true" focusable="false"><use href="/static/icons/bootstrap-icons.svg#laptop"></use></svg>
 Тільки віддалено
      </span>
    <span class="d-inline-flex align-items-center gap-1">
  <svg class="bi bi-svg text-secondary flex-shrink-0" aria-hidden="true" focusable="false"><use href="/static/icons/bootstrap-icons.svg#geo-alt"></use></svg>
      <span>
        ${o.location !== undefined ? `<span class="location-text">${o.location}</span>` : ""}
      </span>
    </span>
      <span class="d-inline-flex align-items-center gap-1 text-nowrap">
  <svg class="bi bi-svg text-secondary" aria-hidden="true" focusable="false"><use href="/static/icons/bootstrap-icons.svg#lightning-charge"></use></svg>
 4 роки досвіду
      </span>
      ${o.english ? `<span class="d-inline-flex align-items-center gap-1 text-nowrap">
  <svg class="bi bi-svg text-secondary" aria-hidden="true" focusable="false"><use href="/static/icons/bootstrap-icons.svg#translate"></use></svg>
 ${o.english}
      </span>` : ""}
  </div>
    <div class="job-item__tags">
    <span class="badge badge-job-tag">
      Продуктова компанія
    </span>
</div>
  </div>
        <div class="fs-4 my-2">
  <div id="job-description-${o.id}">
    <span class="js-truncated-text">Teaser text with <span class="location-text">TEASER LOCATION</span>... </span>
  </div>
        </div>
    </div>
  </div>`;
}

export interface LdOpts {
  id: number;
  title: string;
  company?: string;
  datePosted?: string;
  remote?: boolean;
  employmentType?: string;
  months?: number;
  category?: string;
  description?: string;
  slug?: string;
}

export function ld(o: LdOpts): Record<string, unknown> {
  return {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    category: o.category ?? "Fullstack",
    datePosted: o.datePosted ?? "2026-10-30T14:19:11.367967",
    description: o.description ?? "Structured description.",
    directApply: true,
    employmentType: o.employmentType ?? "FULL_TIME",
    experienceRequirements: { "@type": "OccupationalExperienceRequirements", monthsOfExperience: o.months ?? 48.0 },
    hiringOrganization: { "@type": "Organization", name: o.company ?? "Acme" },
    identifier: o.id,
    ...(o.remote === false
      ? {
          jobLocation: [
            { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: "Польща", addressLocality: [] } },
            { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: "Україна", addressLocality: ["Львів"] } },
          ],
        }
      : { jobLocationType: "TELECOMMUTE" }),
    title: o.title,
    url: `https://djinni.co/jobs/${o.id}-${o.slug ?? "test-role"}/`,
    validThrough: "2026-11-29T14:19:11.367967",
  };
}

/** Djinni's pagination: the first pages, an ellipsis, then the last two. No block at all when there is one page. */
function pagination(current: number, last: number): string {
  if (last <= 1) return "";
  const shown = [...new Set([1, 2, 3, 4, last - 1, last])].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  const items: string[] = [];
  let prev = 0;
  for (const n of shown) {
    if (n > prev + 1) items.push(`<li class="page-item disabled"><span class="page-link">…</span></li>`);
    items.push(
      n === current
        ? `<li class="page-item active" aria-current="page">
            <span class="page-link">${n}</span>
          </li>`
        : `<li class="page-item ">
            <a
              class="page-link"
                href="?primary_keyword=Python&amp;page=${n}"
            >
              ${n}
            </a>
          </li>`,
    );
    prev = n;
  }
  return `<ul
      class="pagination pagination_with_numbers"
    >
        <li class="page-item disabled">
          <a class="page-link" href="#" tabindex="-1" aria-disabled="True"></a>
        </li>
${items.join("\n")}
    </ul>`;
}

/** What Djinni shows in <main> instead of cards when nothing matches (live 2026-12-07). */
export const EMPTY_NOTICE = `<div>
                <p class="text-secondary">
                  Немає вакансій за обраними фільтрами
                </p>
              </div>`;

/** `n` minimal cards with ids from `firstId` up. */
export function cards(n: number, firstId = 900100): string[] {
  return Array.from({ length: n }, (_, i) => card({ id: String(firstId + i), title: `Role ${i + 1}`, company: "Acme" }));
}

/**
 * A search page. `total` is the count in the "Всі" tab; by default it is
 * consistent with `lastPage` and the cards given, and `null` leaves it out.
 */
export function searchPage(
  cards: string[],
  postings: unknown[] | string,
  lastPage = 1,
  currentPage = 1,
  total: number | null = Math.max(lastPage - 1, 0) * 15 + cards.length,
): string {
  const json = typeof postings === "string" ? postings : JSON.stringify(postings);
  const tabs =
    total === null
      ? ""
      : `<div class="nav-dj-tabs-bar">
  <ul class="nav nav-pills nav-dj-tabs">
      <li class="nav-item">
        <a href="/jobs/" class="nav-link active"
           aria-current="page"
           data-cy="jobs-tab-all">
          Всі
            <span class="nav-dj-tabs__count">${total}</span>
        </a>
      </li>
  </ul>
</div>`;
  return `<!doctype html><html lang="uk"><head>
<script type="application/ld+json">
      ${json}
</script></head><body>
<header class="mb-2">
  <div class="d-flex flex-wrap justify-content-between align-items-center column-gap-3 row-gap-2 mb-2">
    <h1 class="mb-0">
      Вакансії
    </h1>
<select id="jobs_sortby" name="sortby" class="form-select form-select-sm js-jobs-sort-select" aria-label="Сортувати">
    <option value="date" selected>Спочатку нові</option>
</select>
  </div>
  ${tabs}
</header>
<main id="jobs_main">
  ${cards.length === 0 ? EMPTY_NOTICE : ""}
  <ul class="list-unstyled list-jobs mb-4">
${cards.join("\n")}
  </ul>
  ${pagination(currentPage, lastPage)}
</main>
<footer><span class="location-text">FOOTER LOCATION</span></footer>
</body></html>`;
}

export interface DetailOpts {
  id: number;
  title: string;
  company: string;
  descriptionHtml: string;
  postings?: unknown[] | string;
  tier?: string;
  /** A public salary, shown instead of the tier (live markup 2026-12-07). */
  salary?: string;
  english?: string;
  location?: string;
}

export function detailPage(o: DetailOpts): string {
  const postings = o.postings ?? [ld({ id: o.id, title: o.title, company: o.company })];
  const json = typeof postings === "string" ? postings : JSON.stringify(Array.isArray(postings) ? postings[0] : postings);
  return `<!doctype html><html lang="uk"><head>
<script type="application/ld+json">${json}</script></head><body>
<div class="container job-post-page">
  <header>
    <div class="row">
      <div class="col">
              <h1 class="m-0 mb-1 fs-2">
                ${o.title}
              </h1>
              <div class="d-flex flex-wrap align-items-center column-gap-1">
                   <a
                    href="https://djinni.co/jobs/company-${o.company.toLowerCase()}/"
                    class="text-secondary fw-medium"
                  >
                    ${o.company}
                  </a>
              </div>
      </div>
      <div class="col-auto">
        <div class="fs-3 fw-bold">
    ${
      o.salary
        ? `<span class="text-success text-nowrap">
    ${o.salary}
</span>`
        : `<span class="text-body-tertiary fw-medium" data-bs-toggle="tooltip" title="Рівень зарплати">${o.tier ?? "$$$"}</span>`
    }
        </div>
      </div>
    </div>
  </header>
  <div class="row">
    <div class="col-lg-8 order-lg-0 order-1">
      <div class="mb-4 job-post__description">
        ${o.descriptionHtml}
      </div>
    </div>
    <div class="col-lg-4 order-lg-1 order-0 mb-4 mb-lg-0">
<aside>
    <div class="card card-body">
  <ul class="list-unstyled list-mb-3 font-size-small mb-0">
    <li><div><strong class="font-weight-600 capitalize-first-letter">Виключно від 4 років досвіду</strong></div></li>
    <li><strong class="d-block font-weight-600">Тільки віддалено</strong></li>
    <li>
  <strong class="d-block font-weight-600">
    <span class="location-text">${o.location ?? "Країни Європи та Україна"}</span>
</strong>
      <div class="font-size-extra-small">Країни, де розглядаємо кандидатів</div>
    </li>
    <li><ul class="list-unstyled"><li><div>
      <strong class="font-weight-600 capitalize-first-letter">
        ${o.english ?? "Англійська B1 – Середній"}
      </strong>
    </div></li><li><div>
      <strong class="font-weight-600 capitalize-first-letter">Українська Носій мови</strong>
    </div></li></ul></li>
    <li><strong class="d-block font-weight-600">Fullstack</strong></li>
  </ul>
    </div>
</aside>
    </div>
  </div>
</div>
</body></html>`;
}
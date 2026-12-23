import { api } from '../api.js';
import {
  debounce,
  escapeHtml,
  formatDate,
  formatRelativeDate,
  getInitials,
  refreshIcons,
  safeUrl
} from '../utils/dom.js';
import { confirmModal, openModal, renderEmptyState, renderErrorState, renderSkeleton, toast } from '../utils/ui.js';

const DEFAULT_FILTERS = {
  q: '',
  location: '',
  category: '',
  type: '',
  workMode: '',
  source: '',
  datePosted: '',
  sort: 'newest',
  page: 1
};

const DATE_LABELS = {
  '24h': 'Past 24 hours',
  '3d': 'Past 3 days',
  '7d': 'Past 7 days',
  '30d': 'Past 30 days'
};

const STATUS_BADGE = {
  Wishlist: 'badge-status-wishlist',
  Applied: 'badge-status-applied',
  Interview: 'badge-status-interview',
  Offer: 'badge-status-offer',
  Rejected: 'badge-status-rejected'
};

const DESC_ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'blockquote', 'code', 'pre', 'hr',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span'
]);

const DESC_DROP_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed',
  'form', 'input', 'button', 'textarea', 'select',
  'svg', 'math', 'meta', 'link', 'noscript'
]);

function decodeEntitiesOnce(str) {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function renderJobHtml(raw) {
  if (!raw || typeof raw !== 'string') return '';

  let input = raw;
  const escapedTagRegex = /&(?:amp;)?lt;\/?(?:p|div|span|strong|b|em|i|u|ul|ol|li|br|h[1-6]|table|tr|td|th|a)\b/gi;

  // Decode escaped HTML even if a real tag appears elsewhere in the description
  for (let i = 0; i < 3; i += 1) {
    const matches = input.match(escapedTagRegex) || [];
    const startsWithEscapedTag = /^\s*&(?:amp;)?lt;\/?(?:p|div|span|strong|b|em|i|ul|ol|li|br|h[1-6])\b/i.test(input);
    if (matches.length >= 2 || startsWithEscapedTag) {
      const decoded = decodeEntitiesOnce(input);
      if (decoded === input) break;
      input = decoded;
    } else {
      break;
    }
  }

  let sanitized = input;
  if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
    sanitized = window.DOMPurify.sanitize(input, {
      ALLOWED_TAGS: [...DESC_ALLOWED_TAGS],
      ALLOWED_ATTR: ['href', 'target', 'rel']
    });
  }

  const doc = new DOMParser().parseFromString(sanitized, 'text/html');
  const out = document.createElement('div');

  function cleanNode(node, parent) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName.toLowerCase();
    if (DESC_DROP_TAGS.has(tag)) return;

    if (!DESC_ALLOWED_TAGS.has(tag)) {
      node.childNodes.forEach((child) => cleanNode(child, parent));
      return;
    }

    const el = document.createElement(tag);
    if (tag === 'a') {
      const href = safeUrl(node.getAttribute('href'));
      if (href) {
        el.setAttribute('href', href);
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }

    node.childNodes.forEach((child) => cleanNode(child, el));
    parent.appendChild(el);
  }

  doc.body.childNodes.forEach((child) => cleanNode(child, out));
  return out.innerHTML;
}

function normalizeUrlKey(url) {
  return String(url || '').trim().toLowerCase().replace(/\/+$/, '');
}

function formatLabel(value) {
  if (!value) return '';
  if (value.toLowerCase() === 'onsite') return 'On-site';
  return value
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('-');
}

function renderLogo(job, sizeClass = '') {
  const logoUrl = safeUrl(job.logo);
  const initials = escapeHtml(getInitials(job.company || job.title));
  if (logoUrl) {
    return `
      <div class="job-logo ${sizeClass}">
        <img src="${escapeHtml(logoUrl)}" alt="" data-fallback="${initials}" loading="lazy" />
      </div>
    `;
  }
  return `<div class="job-logo ${sizeClass}">${initials}</div>`;
}

function attachLogoFallbacks(root) {
  root.querySelectorAll('img[data-fallback]').forEach((img) => {
    img.addEventListener(
      'error',
      () => {
        const parent = img.parentElement;
        if (parent) {
          parent.textContent = img.getAttribute('data-fallback') || '?';
        }
      },
      { once: true }
    );
  });
}

function buildPageNumbers(current, total) {
  const pages = [];
  if (total <= 7) {
    for (let i = 1; i <= total; i += 1) pages.push(i);
    return pages;
  }

  pages.push(1);
  if (current > 3) pages.push('...');

  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let i = start; i <= end; i += 1) pages.push(i);

  if (current < total - 2) pages.push('...');
  pages.push(total);
  return pages;
}

export function renderJobsPage(container, { actionsEl }) {
  const filters = { ...DEFAULT_FILTERS };
  let jobs = [];
  let facets = { categories: [], types: [], workModes: [], sources: [] };
  let sourcesInfo = [];
  let fetchedAt = null;
  let warning = '';
  let total = 0;
  let totalPages = 1;
  let limit = 15;
  let selectedJobId = '';
  let savedAppsByUrl = new Map();
  let savedSearches = [];
  let requestSeq = 0;

  if (actionsEl) {
    actionsEl.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="jobsRefreshBtn" title="Refresh listings">
        <i data-lucide="refresh-cw"></i>
        <span>Refresh</span>
      </button>
    `;
    refreshIcons(actionsEl);
  }

  container.innerHTML = `
    <div class="jobs-page">
      <div class="jobs-mobile-bar">
        <button type="button" class="btn btn-secondary btn-sm" id="mobileFilterToggle">
          <i data-lucide="sliders-horizontal"></i>
          <span>Filters</span>
          <span class="badge badge-brand" id="mobileFilterCount" style="display: none;">0</span>
        </button>
        <span class="jobs-mobile-count" id="mobileResultCount"></span>
      </div>

      <div class="jobs-layout" id="jobsLayout">
        <!-- Column 1: Filters & Saved Searches -->
        <aside class="jobs-filters card" id="jobsFiltersPanel" aria-label="Job filters">
          <div class="jobs-panel-header">
            <h3>Filters</h3>
            <button type="button" class="jobs-text-btn" id="clearFiltersBtn" style="display: none;">Clear all</button>
          </div>

          <div class="jobs-filters-body">
            <div class="form-group">
              <label class="form-label" for="filterQ">Keyword</label>
              <div class="input-group">
                <i class="input-icon-left" data-lucide="search"></i>
                <input id="filterQ" class="input has-left-icon" type="search" placeholder="Role or skill" />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="filterLocation">Location</label>
              <div class="input-group">
                <i class="input-icon-left" data-lucide="map-pin"></i>
                <input id="filterLocation" class="input has-left-icon" type="search" placeholder="City or remote" />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="filterCategory">Category</label>
              <select id="filterCategory" class="select">
                <option value="">All categories</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="filterType">Job type</label>
              <select id="filterType" class="select">
                <option value="">All types</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="filterWorkMode">Work mode</label>
              <select id="filterWorkMode" class="select">
                <option value="">Any mode</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="filterSource">Source</label>
              <select id="filterSource" class="select">
                <option value="">All sources</option>
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="filterDatePosted">Date posted</label>
              <select id="filterDatePosted" class="select">
                <option value="">Any time</option>
                <option value="24h">Past 24 hours</option>
                <option value="3d">Past 3 days</option>
                <option value="7d">Past 7 days</option>
                <option value="30d">Past 30 days</option>
              </select>
            </div>

            <button type="button" class="btn btn-secondary btn-sm btn-block" id="saveSearchBtn">
              <i data-lucide="bookmark-plus"></i>
              <span>Save current search</span>
            </button>

            <div class="saved-searches-section">
              <div class="saved-searches-header">Saved searches</div>
              <div id="savedSearchesList" class="saved-searches-list"></div>
            </div>
          </div>
        </aside>

        <!-- Column 2: Job Rows -->
        <section class="jobs-list-panel card" aria-label="Job listings">
          <div class="jobs-list-header">
            <div class="jobs-result-meta">
              <span id="jobsResultCount" class="jobs-result-count">Loading jobs...</span>
              <span id="jobsUpdatedAt" class="jobs-updated-at"></span>
            </div>
            <div class="jobs-sort-wrap">
              <label for="sortSelect" class="sr-only">Sort jobs</label>
              <select id="sortSelect" class="select jobs-sort-select">
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="title">Title (A–Z)</option>
                <option value="company">Company (A–Z)</option>
              </select>
            </div>
          </div>

          <div id="jobsWarningBanner"></div>
          <div id="filterChipsBar" class="filter-chips-bar" style="display: none;"></div>
          <div id="jobsListBody" class="jobs-list-body"></div>
          <div id="jobsPagination" class="jobs-pagination" style="display: none;"></div>
          <div class="jobs-attribution" id="jobsAttribution">
            Listings sourced from
            <a href="https://remotive.com" target="_blank" rel="noopener noreferrer">Remotive</a>
            and
            <a href="https://www.arbeitnow.com" target="_blank" rel="noopener noreferrer">Arbeitnow</a>.
          </div>
        </section>

        <!-- Column 3: Selected Job Details -->
        <section class="jobs-detail-panel card" id="jobsDetailPanel" aria-label="Selected job details">
          <div id="jobsDetailBody" class="jobs-detail-body"></div>
        </section>
      </div>
    </div>
  `;

  const layout = container.querySelector('#jobsLayout');
  const mobileFilterToggle = container.querySelector('#mobileFilterToggle');
  const mobileFilterCount = container.querySelector('#mobileFilterCount');
  const mobileResultCount = container.querySelector('#mobileResultCount');
  const clearFiltersBtn = container.querySelector('#clearFiltersBtn');
  const filterQ = container.querySelector('#filterQ');
  const filterLocation = container.querySelector('#filterLocation');
  const filterCategory = container.querySelector('#filterCategory');
  const filterType = container.querySelector('#filterType');
  const filterWorkMode = container.querySelector('#filterWorkMode');
  const filterSource = container.querySelector('#filterSource');
  const filterDatePosted = container.querySelector('#filterDatePosted');
  const saveSearchBtn = container.querySelector('#saveSearchBtn');
  const savedSearchesList = container.querySelector('#savedSearchesList');
  const sortSelect = container.querySelector('#sortSelect');
  const resultCountEl = container.querySelector('#jobsResultCount');
  const updatedAtEl = container.querySelector('#jobsUpdatedAt');
  const warningBanner = container.querySelector('#jobsWarningBanner');
  const filterChipsBar = container.querySelector('#filterChipsBar');
  const listBody = container.querySelector('#jobsListBody');
  const paginationEl = container.querySelector('#jobsPagination');
  const attributionEl = container.querySelector('#jobsAttribution');
  const detailPanel = container.querySelector('#jobsDetailPanel');
  const detailBody = container.querySelector('#jobsDetailBody');
  const refreshBtn = actionsEl?.querySelector('#jobsRefreshBtn');

  function getActiveFilterEntries() {
    const entries = [];
    if (filters.q) entries.push({ key: 'q', label: `"${filters.q}"` });
    if (filters.location) entries.push({ key: 'location', label: `Location: ${filters.location}` });
    if (filters.category) entries.push({ key: 'category', label: `Category: ${filters.category}` });
    if (filters.type) entries.push({ key: 'type', label: `Type: ${formatLabel(filters.type)}` });
    if (filters.workMode) entries.push({ key: 'workMode', label: `Mode: ${formatLabel(filters.workMode)}` });
    if (filters.source) entries.push({ key: 'source', label: `Source: ${filters.source}` });
    if (filters.datePosted) entries.push({ key: 'datePosted', label: DATE_LABELS[filters.datePosted] || filters.datePosted });
    return entries;
  }

  function syncFilterInputs() {
    filterQ.value = filters.q;
    filterLocation.value = filters.location;
    filterCategory.value = filters.category;
    filterType.value = filters.type;
    filterWorkMode.value = filters.workMode;
    filterSource.value = filters.source;
    filterDatePosted.value = filters.datePosted;
    sortSelect.value = filters.sort;
  }

  function populateSelect(selectEl, defaultLabel, values, currentValue, formatter = (v) => v) {
    const options = [...values];
    if (currentValue && !options.some((v) => v.toLowerCase() === currentValue.toLowerCase())) {
      options.unshift(currentValue);
    }
    selectEl.innerHTML =
      `<option value="">${escapeHtml(defaultLabel)}</option>` +
      options
        .map((val) => {
          const selected = currentValue && val.toLowerCase() === currentValue.toLowerCase() ? 'selected' : '';
          return `<option value="${escapeHtml(val)}" ${selected}>${escapeHtml(formatter(val))}</option>`;
        })
        .join('');
  }

  function renderFacetOptions() {
    populateSelect(filterCategory, 'All categories', facets.categories || [], filters.category);
    populateSelect(filterType, 'All types', facets.types || [], filters.type, formatLabel);
    populateSelect(filterWorkMode, 'Any mode', facets.workModes || [], filters.workMode, formatLabel);
    populateSelect(filterSource, 'All sources', facets.sources || [], filters.source);
  }

  function renderFilterChips() {
    const active = getActiveFilterEntries();
    clearFiltersBtn.style.display = active.length ? 'inline-flex' : 'none';
    mobileFilterCount.textContent = String(active.length);
    mobileFilterCount.style.display = active.length ? 'inline-flex' : 'none';

    if (!active.length) {
      filterChipsBar.style.display = 'none';
      filterChipsBar.innerHTML = '';
      return;
    }

    filterChipsBar.style.display = 'flex';
    filterChipsBar.innerHTML =
      active
        .map(
          (item) => `
            <span class="filter-chip">
              <span>${escapeHtml(item.label)}</span>
              <button type="button" data-clear-key="${escapeHtml(item.key)}" aria-label="Remove filter">
                <i data-lucide="x"></i>
              </button>
            </span>
          `
        )
        .join('') +
      `<button type="button" class="jobs-text-btn" id="chipsClearAllBtn">Clear all</button>`;

    filterChipsBar.querySelectorAll('[data-clear-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-clear-key');
        filters[key] = '';
        filters.page = 1;
        syncFilterInputs();
        loadJobs();
      });
    });

    filterChipsBar.querySelector('#chipsClearAllBtn')?.addEventListener('click', clearAllFilters);
    refreshIcons(filterChipsBar);
  }

  function renderSavedSearches() {
    if (!savedSearches.length) {
      savedSearchesList.innerHTML = '<p class="saved-searches-empty">No saved searches yet.</p>';
      return;
    }

    savedSearchesList.innerHTML = savedSearches
      .map(
        (item) => `
          <div class="saved-search-item">
            <button type="button" class="saved-search-apply" data-apply-id="${escapeHtml(item._id)}">
              <i data-lucide="bookmark"></i>
              <span>${escapeHtml(item.name)}</span>
            </button>
            <button type="button" class="saved-search-del" data-del-id="${escapeHtml(item._id)}" aria-label="Delete saved search">
              <i data-lucide="x"></i>
            </button>
          </div>
        `
      )
      .join('');

    savedSearchesList.querySelectorAll('[data-apply-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-apply-id');
        const found = savedSearches.find((s) => String(s._id) === id);
        if (!found) return;
        Object.assign(filters, DEFAULT_FILTERS, found.filters || {}, { sort: filters.sort, page: 1 });
        syncFilterInputs();
        renderFacetOptions();
        layout.classList.remove('filters-open');
        loadJobs();
      });
    });

    savedSearchesList.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-id');
        const found = savedSearches.find((s) => String(s._id) === id);
        const ok = await confirmModal({
          title: 'Delete saved search?',
          message: `Remove "${found?.name || 'this search'}" from your saved searches?`,
          confirmText: 'Delete',
          cancelText: 'Cancel',
          danger: true
        });
        if (!ok) return;
        try {
          const data = await api.delete(`/jobs/saved-searches/${encodeURIComponent(id)}`);
          savedSearches = Array.isArray(data?.savedSearches) ? data.savedSearches : [];
          renderSavedSearches();
          toast.success('Saved search removed.');
        } catch (err) {
          toast.error(err.message || 'Could not delete saved search.');
        }
      });
    });

    refreshIcons(savedSearchesList);
  }

  function renderAttribution() {
    if (!sourcesInfo.length) return;
    const links = sourcesInfo.map((src) => {
      const href = safeUrl(src.url);
      const countText = src.ok ? ` (${src.count})` : ' (unavailable)';
      if (!href) return `${escapeHtml(src.name)}${countText}`;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.name)}</a>${escapeHtml(countText)}`;
    });
    attributionEl.innerHTML = `Listings sourced from ${links.join(' and ')}.`;
  }

  function renderJobRows() {
    if (!jobs.length) {
      const hasFilters = getActiveFilterEntries().length > 0;
      renderEmptyState(listBody, {
        icon: 'search-x',
        title: 'No matching jobs found',
        message: hasFilters
          ? 'Try broadening your keywords or clearing some filters.'
          : 'No listings are currently available from the job boards.',
        actionLabel: hasFilters ? 'Clear filters' : '',
        onAction: hasFilters ? clearAllFilters : undefined
      });
      return;
    }

    const html = jobs
      .map((job) => {
        const isSelected = job.id === selectedJobId;
        const savedApp = savedAppsByUrl.get(normalizeUrlKey(job.url));
        const savedBadge = savedApp
          ? `<span class="badge ${STATUS_BADGE[savedApp.status] || 'badge-neutral'}">${escapeHtml(savedApp.status)}</span>`
          : '';
        const postedRel = job.postedAt ? formatRelativeDate(job.postedAt) : '';

        return `
          <button
            type="button"
            class="job-row ${isSelected ? 'selected' : ''}"
            data-job-id="${escapeHtml(job.id)}"
          >
            ${renderLogo(job)}
            <div class="job-row-content">
              <div class="job-row-top">
                <div class="job-row-title">${escapeHtml(job.title || 'Untitled role')}</div>
                ${savedBadge}
              </div>
              <div class="job-row-company">${escapeHtml(job.company || 'Company unlisted')}</div>
              <div class="job-row-meta">
                ${job.location ? `<span><i data-lucide="map-pin"></i>${escapeHtml(job.location)}</span>` : ''}
                ${job.type ? `<span>${escapeHtml(formatLabel(job.type))}</span>` : ''}
                ${job.workMode ? `<span>${escapeHtml(formatLabel(job.workMode))}</span>` : ''}
                ${job.salary ? `<span class="job-row-salary">${escapeHtml(job.salary)}</span>` : ''}
              </div>
              <div class="job-row-bottom">
                <span>${postedRel ? escapeHtml(postedRel) : 'Date unlisted'}</span>
                <span class="badge badge-neutral">${escapeHtml(job.source)}</span>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    listBody.innerHTML = `<div class="job-rows">${html}</div>`;
    attachLogoFallbacks(listBody);
    refreshIcons(listBody);

    listBody.querySelectorAll('.job-row').forEach((rowBtn) => {
      rowBtn.addEventListener('click', () => {
        const id = rowBtn.getAttribute('data-job-id');
        if (!id) return;
        selectedJobId = id;
        listBody.querySelectorAll('.job-row').forEach((el) => {
          el.classList.toggle('selected', el.getAttribute('data-job-id') === id);
        });
        renderJobDetail();
        if (window.innerWidth < 1160) {
          detailPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  function renderPagination() {
    if (!total || totalPages <= 1) {
      paginationEl.style.display = 'none';
      paginationEl.innerHTML = '';
      return;
    }

    const pages = buildPageNumbers(filters.page, totalPages);
    paginationEl.style.display = 'flex';
    paginationEl.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" data-page="${filters.page - 1}" ${filters.page <= 1 ? 'disabled' : ''}>
        <i data-lucide="chevron-left"></i>
        <span>Prev</span>
      </button>
      <div class="pagination-pages">
        ${pages
          .map((p) => {
            if (p === '...') return '<span class="pagination-ellipsis">&hellip;</span>';
            return `<button type="button" class="pagination-btn ${p === filters.page ? 'active' : ''}" data-page="${p}">${p}</button>`;
          })
          .join('')}
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-page="${filters.page + 1}" ${filters.page >= totalPages ? 'disabled' : ''}>
        <span>Next</span>
        <i data-lucide="chevron-right"></i>
      </button>
    `;

    paginationEl.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = Number(btn.getAttribute('data-page'));
        if (!Number.isInteger(next) || next < 1 || next > totalPages || next === filters.page) return;
        filters.page = next;
        loadJobs();
        listBody.scrollTop = 0;
        if (window.innerWidth < 1160) {
          container.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    refreshIcons(paginationEl);
  }

  function renderJobDetail() {
    const job = jobs.find((item) => item.id === selectedJobId);
    if (!job) {
      renderEmptyState(detailBody, {
        icon: 'file-text',
        title: 'Select a job',
        message: 'Choose a listing from the list to view full details.'
      });
      return;
    }

    const savedApp = savedAppsByUrl.get(normalizeUrlKey(job.url));
    const applyHref = safeUrl(job.url);
    const sourceHome = job.source === 'Remotive' ? 'https://remotive.com' : 'https://www.arbeitnow.com';
    const postedExact = job.postedAt ? formatDate(job.postedAt) : '';
    const postedRel = job.postedAt ? formatRelativeDate(job.postedAt) : '';
    const cleanDescription = renderJobHtml(job.description);

    const facts = [];
    if (job.type) facts.push(`<span class="badge badge-neutral">${escapeHtml(formatLabel(job.type))}</span>`);
    if (job.workMode) facts.push(`<span class="badge badge-info">${escapeHtml(formatLabel(job.workMode))}</span>`);
    if (job.category) facts.push(`<span class="badge badge-neutral">${escapeHtml(job.category)}</span>`);
    if (job.salary) facts.push(`<span class="badge badge-success">${escapeHtml(job.salary)}</span>`);

    const tagsHtml = Array.isArray(job.tags) && job.tags.length
      ? `
        <div class="job-detail-section">
          <h4>Tags</h4>
          <div class="job-tags-list">
            ${job.tags.map((tag) => `<span class="badge badge-neutral">${escapeHtml(tag)}</span>`).join('')}
          </div>
        </div>
      `
      : '';

    const saveBtnLabel = savedApp ? `Saved (${savedApp.status})` : 'Save to Wishlist';
    const saveBtnIcon = savedApp ? 'check' : 'bookmark';

    detailBody.innerHTML = `
      <div class="job-detail-top-nav">
        <button type="button" class="jobs-text-btn" id="backToListBtn">
          <i data-lucide="arrow-left"></i>
          <span>Back to results</span>
        </button>
      </div>

      <div class="job-detail-header">
        ${renderLogo(job, 'job-logo-lg')}
        <div class="job-detail-heading">
          <h2>${escapeHtml(job.title || 'Untitled role')}</h2>
          <div class="job-detail-company">${escapeHtml(job.company || 'Company unlisted')}</div>
          <div class="job-detail-submeta">
            ${job.location ? `<span><i data-lucide="map-pin"></i>${escapeHtml(job.location)}</span>` : ''}
            ${postedExact ? `<span><i data-lucide="calendar"></i>Posted ${escapeHtml(postedExact)}${postedRel ? ` (${escapeHtml(postedRel)})` : ''}</span>` : ''}
            <span>
              <i data-lucide="globe"></i>
              Via <a href="${escapeHtml(sourceHome)}" target="_blank" rel="noopener noreferrer">${escapeHtml(job.source)}</a>
            </span>
          </div>
        </div>
      </div>

      ${facts.length ? `<div class="job-detail-facts">${facts.join('')}</div>` : ''}

      <div class="job-detail-actions">
        ${
          applyHref
            ? `<button type="button" class="btn btn-primary" id="applyJobBtn"><i data-lucide="external-link"></i><span>Apply</span></button>`
            : `<button type="button" class="btn btn-primary" disabled>Apply link unavailable</button>`
        }
        <button type="button" class="btn btn-secondary" id="wishlistJobBtn" ${savedApp ? 'disabled' : ''}>
          <i data-lucide="${saveBtnIcon}"></i>
          <span>${escapeHtml(saveBtnLabel)}</span>
        </button>
      </div>

      ${tagsHtml}

      <div class="job-detail-section">
        <h4>Job description</h4>
        ${
          cleanDescription
            ? `<div class="job-desc-content">${cleanDescription}</div>`
            : `<p class="job-desc-empty">No description was provided by ${escapeHtml(job.source)}.</p>`
        }
      </div>

      <div class="job-detail-footer">
        Source:
        <a href="${escapeHtml(sourceHome)}" target="_blank" rel="noopener noreferrer">${escapeHtml(job.source)}</a>
        ${
          applyHref
            ? ` &middot; <a href="${escapeHtml(applyHref)}" target="_blank" rel="noopener noreferrer">View original listing</a>`
            : ''
        }
      </div>
    `;

    attachLogoFallbacks(detailBody);
    refreshIcons(detailBody);

    detailBody.querySelector('#backToListBtn')?.addEventListener('click', () => {
      listBody.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    detailBody.querySelector('#wishlistJobBtn')?.addEventListener('click', async () => {
      await saveJob(job, 'Wishlist');
    });

    detailBody.querySelector('#applyJobBtn')?.addEventListener('click', () => {
      if (!applyHref) return;
      window.open(applyHref, '_blank', 'noopener,noreferrer');

      const existing = savedAppsByUrl.get(normalizeUrlKey(job.url));
      if (existing && existing.status !== 'Wishlist') {
        toast.info(`Opened listing. Already tracked as ${existing.status}.`);
        return;
      }

      const footer = document.createElement('div');
      footer.style.display = 'flex';
      footer.style.gap = '8px';

      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'btn btn-secondary';
      skipBtn.textContent = 'Not yet';

      const markBtn = document.createElement('button');
      markBtn.type = 'button';
      markBtn.className = 'btn btn-primary';
      markBtn.textContent = existing ? 'Move to Applied' : 'Yes, mark Applied';

      footer.appendChild(skipBtn);
      footer.appendChild(markBtn);

      const modal = openModal({
        title: 'Did you apply?',
        body: existing
          ? `Move "${job.title}" at ${job.company} from Wishlist to Applied?`
          : `Track "${job.title}" at ${job.company} as Applied?`,
        footer,
        size: 'sm'
      });

      skipBtn.addEventListener('click', () => modal.close());
      markBtn.addEventListener('click', async () => {
        markBtn.disabled = true;
        if (existing) {
          await updateJobStatus(existing, 'Applied');
        } else {
          await saveJob(job, 'Applied');
        }
        modal.close();
      });
    });
  }

  async function saveJob(job, status) {
    const key = normalizeUrlKey(job.url);
    if (savedAppsByUrl.has(key)) {
      const existing = savedAppsByUrl.get(key);
      toast.info(`Already saved under ${existing.status}.`);
      return;
    }

    try {
      const created = await api.post('/applications', {
        title: job.title || 'Untitled role',
        company: job.company || 'Unknown company',
        location: job.location || '',
        url: job.url,
        source: job.source || 'External',
        status,
        notes: ''
      });
      savedAppsByUrl.set(key, created);
      toast.success(`Saved as ${status}.`);
      renderJobRows();
      renderJobDetail();
    } catch (err) {
      if (err.status === 409) {
        toast.info(err.message || 'This job is already in your tracker.');
        await loadSavedApplications();
        renderJobRows();
        renderJobDetail();
        return;
      }
      toast.error(err.message || 'Could not save job.');
    }
  }

  async function updateJobStatus(appDoc, status) {
    try {
      const updated = await api.put(`/applications/${encodeURIComponent(appDoc._id)}`, {
        status,
        notes: appDoc.notes || ''
      });
      savedAppsByUrl.set(normalizeUrlKey(updated.url || appDoc.url), updated);
      toast.success(`Moved to ${status}.`);
      renderJobRows();
      renderJobDetail();
    } catch (err) {
      toast.error(err.message || 'Could not update application status.');
    }
  }

  async function loadSavedApplications() {
    try {
      const data = await api.get('/applications');
      const map = new Map();
      if (Array.isArray(data)) {
        data.forEach((doc) => {
          if (doc.url) map.set(normalizeUrlKey(doc.url), doc);
        });
      }
      savedAppsByUrl = map;
    } catch {
      // Keep job browsing working even if applications request fails
    }
  }

  async function loadSavedSearches() {
    try {
      const data = await api.get('/jobs/saved-searches');
      savedSearches = Array.isArray(data?.savedSearches) ? data.savedSearches : [];
      renderSavedSearches();
    } catch {
      savedSearchesList.innerHTML = '<p class="saved-searches-empty">Could not load saved searches.</p>';
    }
  }

  function buildQueryString({ forceRefresh = false } = {}) {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.location) params.set('location', filters.location);
    if (filters.category) params.set('category', filters.category);
    if (filters.type) params.set('type', filters.type);
    if (filters.workMode) params.set('workMode', filters.workMode);
    if (filters.source) params.set('source', filters.source);
    if (filters.datePosted) params.set('datePosted', filters.datePosted);
    if (filters.sort) params.set('sort', filters.sort);
    params.set('page', String(filters.page));
    params.set('limit', String(limit));
    if (forceRefresh) params.set('refresh', '1');
    return params.toString();
  }

  async function loadJobs({ forceRefresh = false } = {}) {
    const seq = ++requestSeq;
    renderFilterChips();
    renderSkeleton(listBody, 'list', 5);
    if (!jobs.length) {
      renderSkeleton(detailBody, 'card', 3);
    }
    warningBanner.innerHTML = '';
    paginationEl.style.display = 'none';

    try {
      const data = await api.get(`/jobs?${buildQueryString({ forceRefresh })}`);
      if (seq !== requestSeq) return;

      jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      total = Number(data?.total) || 0;
      totalPages = Number(data?.totalPages) || 1;
      limit = Number(data?.limit) || 15;
      filters.page = Number(data?.page) || 1;
      facets = data?.facets || facets;
      sourcesInfo = Array.isArray(data?.sources) ? data.sources : [];
      fetchedAt = data?.fetchedAt || null;
      warning = data?.warning || '';

      renderFacetOptions();
      renderAttribution();

      const startIdx = total ? (filters.page - 1) * limit + 1 : 0;
      const endIdx = Math.min(total, filters.page * limit);
      resultCountEl.textContent = total
        ? `${total} job${total === 1 ? '' : 's'} (${startIdx}–${endIdx})`
        : '0 jobs';
      mobileResultCount.textContent = `${total} job${total === 1 ? '' : 's'}`;
      updatedAtEl.textContent = fetchedAt ? `Updated ${formatRelativeDate(fetchedAt)}` : '';

      if (warning) {
        warningBanner.innerHTML = `
          <div class="banner banner-info jobs-warning-inner">
            <i data-lucide="info"></i>
            <span>${escapeHtml(warning)}</span>
          </div>
        `;
        refreshIcons(warningBanner);
      }

      if (!jobs.some((j) => j.id === selectedJobId)) {
        selectedJobId = jobs[0]?.id || '';
      }

      renderJobRows();
      renderPagination();
      renderJobDetail();
    } catch (err) {
      if (seq !== requestSeq) return;
      resultCountEl.textContent = 'Could not load jobs';
      mobileResultCount.textContent = '';
      renderErrorState(listBody, {
        title: 'Unable to load job listings',
        message: err.message || 'Check your connection and try again.',
        onRetry: () => loadJobs({ forceRefresh: true })
      });
      renderEmptyState(detailBody, {
        icon: 'cloud-off',
        title: 'Job details unavailable',
        message: 'Retry loading the listings to view details.'
      });
    }
  }

  function clearAllFilters() {
    Object.assign(filters, DEFAULT_FILTERS, { sort: filters.sort });
    syncFilterInputs();
    renderFacetOptions();
    loadJobs();
  }

  function openSaveSearchModal() {
    const active = getActiveFilterEntries();
    if (!active.length) {
      toast.warning('Apply at least one filter before saving a search.');
      return;
    }

    const bodyEl = document.createElement('form');
    bodyEl.className = 'save-search-form';
    bodyEl.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="saveSearchNameInput">Search name</label>
        <input id="saveSearchNameInput" class="input" type="text" maxlength="60" placeholder="e.g. Remote Backend Roles" required />
        <span class="form-error" id="saveSearchError"></span>
      </div>
      <div class="save-search-preview">
        ${active.map((item) => `<span class="badge badge-neutral">${escapeHtml(item.label)}</span>`).join('')}
      </div>
    `;

    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.gap = '8px';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = 'Cancel';

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = 'Save';

    footer.appendChild(cancelBtn);
    footer.appendChild(submitBtn);

    const modal = openModal({
      title: 'Save current search',
      body: bodyEl,
      footer,
      size: 'sm'
    });

    const nameInput = bodyEl.querySelector('#saveSearchNameInput');
    const errorEl = bodyEl.querySelector('#saveSearchError');
    setTimeout(() => nameInput?.focus(), 30);

    async function handleSave(e) {
      if (e) e.preventDefault();
      errorEl.textContent = '';
      const name = nameInput.value.trim();
      if (name.length < 2) {
        errorEl.textContent = 'Enter at least 2 characters.';
        nameInput.classList.add('is-invalid');
        return;
      }

      submitBtn.disabled = true;
      try {
        const data = await api.post('/jobs/saved-searches', {
          name,
          filters: {
            q: filters.q,
            location: filters.location,
            category: filters.category,
            type: filters.type,
            workMode: filters.workMode,
            source: filters.source,
            datePosted: filters.datePosted
          }
        });
        savedSearches = Array.isArray(data?.savedSearches) ? data.savedSearches : savedSearches;
        renderSavedSearches();
        toast.success('Search saved.');
        modal.close();
      } catch (err) {
        errorEl.textContent = err.message || 'Could not save search.';
      } finally {
        submitBtn.disabled = false;
      }
    }

    bodyEl.addEventListener('submit', handleSave);
    submitBtn.addEventListener('click', handleSave);
    cancelBtn.addEventListener('click', () => modal.close());
  }

  // Event bindings
  const debouncedTextSearch = debounce(() => {
    filters.q = filterQ.value.trim();
    filters.location = filterLocation.value.trim();
    filters.page = 1;
    loadJobs();
  }, 300);

  filterQ.addEventListener('input', debouncedTextSearch);
  filterLocation.addEventListener('input', debouncedTextSearch);

  [filterQ, filterLocation].forEach((input) => {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        filters.q = filterQ.value.trim();
        filters.location = filterLocation.value.trim();
        filters.page = 1;
        loadJobs();
      }
    });
  });

  [
    [filterCategory, 'category'],
    [filterType, 'type'],
    [filterWorkMode, 'workMode'],
    [filterSource, 'source'],
    [filterDatePosted, 'datePosted']
  ].forEach(([el, key]) => {
    el.addEventListener('change', () => {
      filters[key] = el.value;
      filters.page = 1;
      loadJobs();
    });
  });

  sortSelect.addEventListener('change', () => {
    filters.sort = sortSelect.value;
    filters.page = 1;
    loadJobs();
  });

  clearFiltersBtn.addEventListener('click', clearAllFilters);
  saveSearchBtn.addEventListener('click', openSaveSearchModal);
  mobileFilterToggle.addEventListener('click', () => {
    layout.classList.toggle('filters-open');
  });

  refreshBtn?.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    await loadJobs({ forceRefresh: true });
    refreshBtn.disabled = false;
  });

  refreshIcons(container);
  savedSearchesList.innerHTML = '<p class="saved-searches-empty">Loading...</p>';

  Promise.allSettled([loadSavedApplications(), loadSavedSearches(), loadJobs()]);
}
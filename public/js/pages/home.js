import { api } from '../api.js';
import { getState } from '../state.js';
import {
  escapeHtml,
  formatDate,
  formatRelativeDate,
  getInitials,
  refreshIcons,
  safeUrl
} from '../utils/dom.js';
import {
  renderEmptyState,
  renderErrorState,
  renderSkeleton,
  toast
} from '../utils/ui.js';

const STATUS_CARDS = [
  {
    key: 'Wishlist',
    label: 'Wishlist',
    note: 'Saved for later',
    color: '#64748b',
    badge: 'badge-status-wishlist'
  },
  {
    key: 'Applied',
    label: 'Applied',
    note: 'Applications sent',
    color: '#2563eb',
    badge: 'badge-status-applied'
  },
  {
    key: 'Interview',
    label: 'Interview',
    note: 'In interview',
    color: '#d97706',
    badge: 'badge-status-interview'
  },
  {
    key: 'Offer',
    label: 'Offer',
    note: 'Offers received',
    color: '#16a34a',
    badge: 'badge-status-offer'
  },
  {
    key: 'Rejected',
    label: 'Rejected',
    note: 'Closed applications',
    color: '#dc2626',
    badge: 'badge-status-rejected'
  }
];

const STATUS_LOOKUP = Object.fromEntries(STATUS_CARDS.map((item) => [item.key, item]));

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFirstName() {
  const raw = String(getState().user?.name || '').trim();
  if (!raw) return 'there';
  return raw.split(/\s+/)[0];
}

function parseDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getFollowUpInfo(dateVal, status) {
  if (!dateVal || status === 'Offer' || status === 'Rejected') return null;
  const target = parseDate(dateVal);
  if (!target) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const targetDay = new Date(target);
  targetDay.setHours(0, 0, 0, 0);
  const diffDays = Math.round((targetDay - today) / 86400000);

  if (diffDays < 0) {
    return { text: `Overdue by ${Math.abs(diffDays)}d`, tone: 'overdue' };
  }
  if (diffDays === 0) {
    return { text: 'Due today', tone: 'soon' };
  }
  if (diffDays <= 3) {
    return { text: `Due in ${diffDays}d`, tone: 'soon' };
  }
  return { text: formatDate(dateVal), tone: 'normal' };
}

function csvCell(value) {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function exportApplicationsCsv(apps) {
  if (!apps.length) {
    toast.info('No applications to export yet.');
    return;
  }

  const headers = [
    'Title',
    'Company',
    'Status',
    'Priority',
    'Location',
    'Work Mode',
    'Job Type',
    'Compensation',
    'Source',
    'Applied Date',
    'Follow-up Date',
    'Contact Name',
    'Contact Email',
    'Tags',
    'URL',
    'Notes',
    'Created At',
    'Updated At'
  ];

  const fmtIso = (val) => {
    const d = parseDate(val);
    return d ? d.toISOString().slice(0, 10) : '';
  };

  const rows = apps.map((doc) => [
    doc.title || '',
    doc.company || '',
    doc.status || 'Wishlist',
    doc.priority || 'Medium',
    doc.location || '',
    doc.workMode || '',
    doc.jobType || '',
    doc.salary || '',
    doc.source || 'Manual',
    fmtIso(doc.appliedAt),
    fmtIso(doc.followUpDate),
    doc.contactName || '',
    doc.contactEmail || '',
    Array.isArray(doc.tags) ? doc.tags.join('; ') : '',
    doc.url || '',
    doc.notes || '',
    fmtIso(doc.createdAt),
    fmtIso(doc.updatedAt)
  ]);

  const csvContent = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(','))
  ].join('\r\n');

  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `job-applications-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  toast.success(`Exported ${apps.length} ${apps.length === 1 ? 'application' : 'applications'} to CSV.`);
}

function getCounts(apps) {
  const counts = {
    Wishlist: 0,
    Applied: 0,
    Interview: 0,
    Offer: 0,
    Rejected: 0
  };

  for (const doc of apps) {
    const key = STATUS_LOOKUP[doc.status] ? doc.status : 'Wishlist';
    counts[key] += 1;
  }

  return counts;
}

function getFollowUps(apps) {
  const items = [];
  let overdueCount = 0;

  for (const doc of apps) {
    const info = getFollowUpInfo(doc.followUpDate, doc.status);
    if (!info) continue;
    if (info.tone === 'overdue') overdueCount += 1;
    items.push({ doc, info, dateMs: parseDate(doc.followUpDate)?.getTime() || 0 });
  }

  items.sort((a, b) => a.dateMs - b.dateMs);
  return { items, overdueCount };
}

function getRecentActivity(apps) {
  const events = [];

  for (const doc of apps) {
    const list = Array.isArray(doc.activity) ? doc.activity : [];
    if (list.length) {
      for (const item of list) {
        const dt = parseDate(item.createdAt) || parseDate(doc.updatedAt || doc.createdAt);
        events.push({
          type: item.type || 'note',
          text: item.text || 'Updated application',
          title: doc.title || 'Untitled job',
          company: doc.company || '',
          createdAt: dt ? dt.toISOString() : '',
          timeMs: dt ? dt.getTime() : 0
        });
      }
    } else if (doc.createdAt) {
      const dt = parseDate(doc.createdAt);
      events.push({
        type: 'created',
        text: `Added to ${doc.status || 'Wishlist'}`,
        title: doc.title || 'Untitled job',
        company: doc.company || '',
        createdAt: dt ? dt.toISOString() : '',
        timeMs: dt ? dt.getTime() : 0
      });
    }
  }

  events.sort((a, b) => b.timeMs - a.timeMs);
  return events.slice(0, 6);
}

export function renderHomePage(container, { actionsEl, navigate }) {
  let allApps = [];

  if (actionsEl) {
    actionsEl.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" id="ovRefreshBtn" title="Refresh counts" aria-label="Refresh counts">
        <i data-lucide="refresh-cw"></i>
      </button>
      <button type="button" class="btn btn-secondary btn-sm" id="ovExportBtn">
        <i data-lucide="download"></i>
        <span>Export CSV</span>
      </button>
      <button type="button" class="btn btn-primary btn-sm" id="ovFindJobsBtn">
        <i data-lucide="search"></i>
        <span>Find Jobs</span>
      </button>
    `;
    refreshIcons(actionsEl);
  }

  const refreshBtn = actionsEl?.querySelector('#ovRefreshBtn');
  const exportBtn = actionsEl?.querySelector('#ovExportBtn');
  const findJobsBtn = actionsEl?.querySelector('#ovFindJobsBtn');

  refreshBtn?.addEventListener('click', () => loadOverview({ isRefresh: true }));
  exportBtn?.addEventListener('click', () => exportApplicationsCsv(allApps));
  findJobsBtn?.addEventListener('click', () => navigate('/jobs'));

  function renderOverview() {
    const counts = getCounts(allApps);
    const followUps = getFollowUps(allApps);
    const activity = getRecentActivity(allApps);
    const recentApps = [...allApps]
      .sort(
        (a, b) =>
          (parseDate(b.updatedAt || b.createdAt)?.getTime() || 0) -
          (parseDate(a.updatedAt || a.createdAt)?.getTime() || 0)
      )
      .slice(0, 6);

    let summaryLine = 'Save jobs from Find Jobs or add one in Tracker to see your counts here.';
    if (allApps.length > 0) {
      summaryLine =
        followUps.overdueCount > 0
          ? `${allApps.length} saved ${allApps.length === 1 ? 'job' : 'jobs'} · ${followUps.overdueCount} follow-up ${followUps.overdueCount === 1 ? 'reminder is' : 'reminders are'} overdue`
          : `${allApps.length} saved ${allApps.length === 1 ? 'job' : 'jobs'} · No overdue follow-ups`;
    }

    const headerHtml = `
      <div class="card ov-header">
        <div>
          <h2>${escapeHtml(getGreeting())}, ${escapeHtml(getFirstName())}</h2>
          <p>${escapeHtml(summaryLine)}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-nav="/tracker">
          <i data-lucide="clipboard-list"></i>
          <span>Open Tracker</span>
        </button>
      </div>
    `;

    const statusCardsHtml = STATUS_CARDS.map(
      (item) => `
        <article class="card ov-count-card" data-nav="/tracker" role="button" tabindex="0">
          <div class="ov-count-top">
            <span class="status-dot" style="background-color: ${item.color};"></span>
            <span class="ov-count-label">${escapeHtml(item.label)}</span>
          </div>
          <div class="ov-count-value">${counts[item.key]}</div>
          <div class="ov-count-note">${escapeHtml(item.note)}</div>
        </article>
      `
    ).join('');

    const countsGridHtml = `
      <section class="ov-counts-grid" aria-label="Application counts">
        <article class="card ov-count-card ov-count-total" data-nav="/tracker" role="button" tabindex="0">
          <div class="ov-count-top">
            <i data-lucide="briefcase" class="ov-count-icon"></i>
            <span class="ov-count-label">Total Saved</span>
          </div>
          <div class="ov-count-value">${allApps.length}</div>
          <div class="ov-count-note">All tracked jobs</div>
        </article>
        ${statusCardsHtml}
      </section>
    `;

    if (!allApps.length) {
      container.innerHTML = `
        <div class="ov-page">
          ${headerHtml}
          ${countsGridHtml}
          <div class="card ov-empty-card" id="ovEmptyHost"></div>
        </div>
      `;
      renderEmptyState(container.querySelector('#ovEmptyHost'), {
        icon: 'clipboard-list',
        title: 'No jobs saved yet',
        message: 'Browse jobs in Find Jobs and click save, or add an application manually in Tracker.',
        actionLabel: 'Browse Find Jobs',
        onAction: () => navigate('/jobs')
      });
      bindNavHandlers();
      refreshIcons(container);
      return;
    }

    const followUpsHtml = followUps.items.length
      ? followUps.items
          .slice(0, 5)
          .map(
            ({ doc, info }) => `
              <button type="button" class="ov-list-row" data-nav="/tracker">
                <div class="ov-avatar">${escapeHtml(getInitials(doc.company || doc.title))}</div>
                <div class="ov-list-info">
                  <div class="ov-list-title">${escapeHtml(doc.title)}</div>
                  <div class="ov-list-sub">${escapeHtml(doc.company)} · ${escapeHtml(doc.status)}</div>
                </div>
                <span class="followup-badge followup-${info.tone}">
                  <i data-lucide="clock"></i>
                  <span>${escapeHtml(info.text)}</span>
                </span>
              </button>
            `
          )
          .join('')
      : `<p class="ov-empty-note">No follow-ups scheduled. You can set a follow-up date on any job inside Tracker.</p>`;

    const activityHtml = activity.length
      ? activity
          .map(
            (item) => `
              <button type="button" class="ov-list-row ov-activity-row" data-nav="/tracker">
                <span class="timeline-dot timeline-dot-${escapeHtml(item.type)}"></span>
                <div class="ov-list-info">
                  <div class="ov-list-title">${escapeHtml(item.text)}</div>
                  <div class="ov-list-sub">
                    ${escapeHtml(item.title)}${item.company ? ` · ${escapeHtml(item.company)}` : ''} · ${escapeHtml(formatRelativeDate(item.createdAt) || 'Just now')}
                  </div>
                </div>
              </button>
            `
          )
          .join('')
      : `<p class="ov-empty-note">No updates yet.</p>`;

    const recentRowsHtml = recentApps
      .map((doc) => {
        const meta = STATUS_LOOKUP[doc.status] || STATUS_LOOKUP.Wishlist;
        const href = safeUrl(doc.url);
        return `
          <tr>
            <td>
              <button type="button" class="tracker-table-role" data-nav="/tracker">
                <span class="tracker-table-title">${escapeHtml(doc.title)}</span>
                <span class="tracker-table-company">${escapeHtml(doc.company)}</span>
              </button>
            </td>
            <td><span class="badge ${meta.badge}">${escapeHtml(doc.status || 'Wishlist')}</span></td>
            <td class="tracker-cell-muted">${escapeHtml(doc.priority || 'Medium')}</td>
            <td><span class="badge badge-neutral">${escapeHtml(doc.source || 'Manual')}</span></td>
            <td class="tracker-cell-muted">${escapeHtml(formatRelativeDate(doc.updatedAt || doc.createdAt) || '—')}</td>
            <td style="text-align: right;">
              ${
                href
                  ? `<a class="btn btn-ghost btn-icon btn-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" title="Open job link" aria-label="Open job link"><i data-lucide="external-link"></i></a>`
                  : '<span class="tracker-cell-muted">—</span>'
              }
            </td>
          </tr>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="ov-page">
        ${headerHtml}
        ${countsGridHtml}

        <div class="ov-two-col">
          <section class="card ov-section-card">
            <div class="ov-section-header">
              <div>
                <h3>Upcoming Follow-ups</h3>
                <p>${followUps.items.length} scheduled</p>
              </div>
              <button type="button" class="ov-link-btn" data-nav="/tracker">Manage</button>
            </div>
            <div class="ov-list">${followUpsHtml}</div>
          </section>

          <section class="card ov-section-card">
            <div class="ov-section-header">
              <div>
                <h3>Recent Activity</h3>
                <p>Latest notes and status changes</p>
              </div>
            </div>
            <div class="ov-list">${activityHtml}</div>
          </section>
        </div>

        <section class="card ov-section-card">
          <div class="ov-section-header">
            <div>
              <h3>Recent Applications</h3>
              <p>Latest ${recentApps.length} saved jobs</p>
            </div>
            <button type="button" class="ov-link-btn" data-nav="/tracker">View all</button>
          </div>
          <div class="ov-table-wrap">
            <table class="tracker-table ov-table">
              <thead>
                <tr>
                  <th>Role &amp; Company</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Source</th>
                  <th>Updated</th>
                  <th style="text-align: right;">Link</th>
                </tr>
              </thead>
              <tbody>${recentRowsHtml}</tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    bindNavHandlers();
    refreshIcons(container);
  }

  function bindNavHandlers() {
    container.querySelectorAll('[data-nav]').forEach((el) => {
      const target = el.getAttribute('data-nav');
      el.addEventListener('click', () => navigate(target));
      if (el.getAttribute('role') === 'button') {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigate(target);
          }
        });
      }
    });
  }

  async function loadOverview({ isRefresh = false } = {}) {
    if (isRefresh && refreshBtn) refreshBtn.disabled = true;
    if (!allApps.length || !isRefresh) {
      renderSkeleton(container, 'card', 3);
    }

    try {
      const data = await api.get('/applications');
      allApps = Array.isArray(data) ? data : [];
      renderOverview();
      if (isRefresh) toast.success('Counts updated.');
    } catch (err) {
      renderErrorState(container, {
        title: 'Could not load overview',
        message: err.message || 'Check that the server is running and try again.',
        onRetry: () => loadOverview()
      });
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  loadOverview();
}
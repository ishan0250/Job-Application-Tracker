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
import {
  confirmModal,
  openModal,
  renderEmptyState,
  renderErrorState,
  renderSkeleton,
  toast
} from '../utils/ui.js';

const STATUSES = ['Wishlist', 'Applied', 'Interview', 'Offer', 'Rejected'];
const PRIORITIES = ['High', 'Medium', 'Low'];
const PRIORITY_RANK = { High: 3, Medium: 2, Low: 1 };
const VIEW_STORAGE_KEY = 'jt_tracker_view';

const STATUS_BADGE = {
  Wishlist: 'badge-status-wishlist',
  Applied: 'badge-status-applied',
  Interview: 'badge-status-interview',
  Offer: 'badge-status-offer',
  Rejected: 'badge-status-rejected'
};

function toDateInputValue(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function formatLabel(value) {
  if (!value) return '';
  if (value.toLowerCase() === 'onsite') return 'On-site';
  return value
    .split('-')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('-');
}

function getFollowUpInfo(dateVal, status) {
  if (!dateVal || status === 'Rejected' || status === 'Offer') return null;
  const target = new Date(dateVal);
  if (Number.isNaN(target.getTime())) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const targetDay = new Date(target);
  targetDay.setHours(0, 0, 0, 0);
  const diffDays = Math.round((targetDay - today) / 86400000);

  if (diffDays < 0) {
    return { text: `Overdue ${Math.abs(diffDays)}d`, tone: 'overdue' };
  }
  if (diffDays === 0) {
    return { text: 'Follow up today', tone: 'soon' };
  }
  if (diffDays <= 3) {
    return { text: `Due in ${diffDays}d`, tone: 'soon' };
  }
  return { text: formatDate(dateVal), tone: 'normal' };
}

function isValidEmail(email) {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(String(email || '').trim());
}

export function renderTrackerPage(container, { actionsEl, navigate }) {
  let apps = [];
  let viewMode = localStorage.getItem(VIEW_STORAGE_KEY) === 'table' ? 'table' : 'board';
  let statusFilter = '';
  let priorityFilter = '';
  let searchQuery = '';
  let sortBy = 'updated';
  let activeDrawerId = '';
  let draggedId = '';

  if (actionsEl) {
    actionsEl.innerHTML = `
      <button type="button" class="btn btn-primary btn-sm" id="trackerAddBtn">
        <i data-lucide="plus"></i>
        <span>Add application</span>
      </button>
    `;
    refreshIcons(actionsEl);
  }

  container.innerHTML = `
    <div class="tracker-page">
      <div class="tracker-summary" id="trackerSummary" aria-label="Status overview"></div>

      <div class="tracker-toolbar card">
        <div class="tracker-toolbar-left">
          <div class="input-group tracker-search-wrap">
            <i class="input-icon-left" data-lucide="search"></i>
            <input
              id="trackerSearch"
              class="input has-left-icon"
              type="search"
              placeholder="Search title, company, tag, or notes"
            />
          </div>

          <select id="trackerPriorityFilter" class="select tracker-select" aria-label="Filter by priority">
            <option value="">All priorities</option>
            <option value="High">High priority</option>
            <option value="Medium">Medium priority</option>
            <option value="Low">Low priority</option>
          </select>

          <select id="trackerSort" class="select tracker-select" aria-label="Sort applications">
            <option value="updated">Recently updated</option>
            <option value="newest">Newest added</option>
            <option value="oldest">Oldest added</option>
            <option value="company">Company (A–Z)</option>
            <option value="title">Title (A–Z)</option>
            <option value="priority">Priority (High–Low)</option>
            <option value="followup">Follow-up date</option>
          </select>

          <button type="button" class="jobs-text-btn" id="trackerClearBtn" style="display: none;">
            <i data-lucide="rotate-ccw"></i>
            <span>Reset</span>
          </button>
        </div>

        <div class="view-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            class="view-toggle-btn ${viewMode === 'board' ? 'active' : ''}"
            data-view="board"
          >
            <i data-lucide="columns"></i>
            <span>Board</span>
          </button>
          <button
            type="button"
            class="view-toggle-btn ${viewMode === 'table' ? 'active' : ''}"
            data-view="table"
          >
            <i data-lucide="table"></i>
            <span>Table</span>
          </button>
        </div>
      </div>

      <div id="trackerBody" class="tracker-body"></div>

      <!-- Slide-over Details Drawer -->
      <div class="drawer-backdrop" id="trackerDrawerBackdrop" aria-hidden="true"></div>
      <aside
        class="drawer-panel"
        id="trackerDrawerPanel"
        role="dialog"
        aria-modal="true"
        aria-label="Application details"
      >
        <div id="trackerDrawerContent" class="drawer-content"></div>
      </aside>
    </div>
  `;

  const addBtn = actionsEl?.querySelector('#trackerAddBtn');
  const summaryEl = container.querySelector('#trackerSummary');
  const searchInput = container.querySelector('#trackerSearch');
  const prioritySelect = container.querySelector('#trackerPriorityFilter');
  const sortSelect = container.querySelector('#trackerSort');
  const clearBtn = container.querySelector('#trackerClearBtn');
  const viewButtons = container.querySelectorAll('.view-toggle-btn');
  const bodyEl = container.querySelector('#trackerBody');
  const drawerBackdrop = container.querySelector('#trackerDrawerBackdrop');
  const drawerPanel = container.querySelector('#trackerDrawerPanel');
  const drawerContent = container.querySelector('#trackerDrawerContent');

  function getFilteredApps() {
    const q = searchQuery.toLowerCase();
    const filtered = apps.filter((doc) => {
      if (statusFilter && doc.status !== statusFilter) return false;
      if (priorityFilter && (doc.priority || 'Medium') !== priorityFilter) return false;
      if (q) {
        const hay = [
          doc.title,
          doc.company,
          doc.location,
          doc.source,
          doc.notes,
          doc.contactName,
          ...(Array.isArray(doc.tags) ? doc.tags : [])
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      switch (sortBy) {
        case 'newest':
          return new Date(b.createdAt) - new Date(a.createdAt);
        case 'oldest':
          return new Date(a.createdAt) - new Date(b.createdAt);
        case 'company':
          return String(a.company || '').localeCompare(String(b.company || ''));
        case 'title':
          return String(a.title || '').localeCompare(String(b.title || ''));
        case 'priority':
          return (
            (PRIORITY_RANK[b.priority || 'Medium'] || 0) -
              (PRIORITY_RANK[a.priority || 'Medium'] || 0) ||
            new Date(b.updatedAt) - new Date(a.updatedAt)
          );
        case 'followup': {
          const da = a.followUpDate ? new Date(a.followUpDate).getTime() : Number.MAX_SAFE_INTEGER;
          const db = b.followUpDate ? new Date(b.followUpDate).getTime() : Number.MAX_SAFE_INTEGER;
          return da - db || new Date(b.updatedAt) - new Date(a.updatedAt);
        }
        default:
          return new Date(b.updatedAt) - new Date(a.updatedAt);
      }
    });

    return filtered;
  }

  function renderSummary() {
    const counts = { Wishlist: 0, Applied: 0, Interview: 0, Offer: 0, Rejected: 0 };
    for (const app of apps) {
      if (counts[app.status] !== undefined) counts[app.status] += 1;
    }

    const pills = [
      { key: '', label: 'All', count: apps.length },
      ...STATUSES.map((s) => ({ key: s, label: s, count: counts[s] }))
    ];

    summaryEl.innerHTML = pills
      .map(
        (pill) => `
          <button
            type="button"
            class="tracker-stat-pill ${statusFilter === pill.key ? 'active' : ''}"
            data-status-pill="${escapeHtml(pill.key)}"
          >
            ${pill.key ? `<span class="status-dot status-dot-${escapeHtml(pill.key.toLowerCase())}"></span>` : ''}
            <span class="tracker-stat-label">${escapeHtml(pill.label)}</span>
            <span class="tracker-stat-count">${pill.count}</span>
          </button>
        `
      )
      .join('');

    summaryEl.querySelectorAll('[data-status-pill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-status-pill') || '';
        statusFilter = statusFilter === val && val !== '' ? '' : val;
        renderSummary();
        renderContent();
      });
    });

    const hasFilters = Boolean(statusFilter || priorityFilter || searchQuery);
    clearBtn.style.display = hasFilters ? 'inline-flex' : 'none';
  }

  function renderCard(doc) {
    const followUp = getFollowUpInfo(doc.followUpDate, doc.status);
    const priority = doc.priority || 'Medium';
    const metaBits = [];
    if (doc.location) metaBits.push(doc.location);
    if (doc.workMode) metaBits.push(formatLabel(doc.workMode));

    const statusOptions = STATUSES.map(
      (s) => `<option value="${escapeHtml(s)}" ${doc.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`
    ).join('');

    return `
      <article
        class="kanban-card"
        draggable="true"
        data-app-id="${escapeHtml(doc._id)}"
      >
        <div class="kanban-card-top">
          <span class="priority-pill priority-${escapeHtml(priority.toLowerCase())}" title="${escapeHtml(priority)} priority">
            <span class="priority-dot"></span>
            ${escapeHtml(priority)}
          </span>
          <span class="badge badge-neutral">${escapeHtml(doc.source || 'Manual')}</span>
        </div>

        <h4 class="kanban-card-title">${escapeHtml(doc.title)}</h4>
        <div class="kanban-card-company">${escapeHtml(doc.company)}</div>

        ${
          metaBits.length
            ? `<div class="kanban-card-meta"><i data-lucide="map-pin"></i><span>${escapeHtml(metaBits.join(' · '))}</span></div>`
            : ''
        }

        ${doc.salary ? `<div class="kanban-card-salary">${escapeHtml(doc.salary)}</div>` : ''}

        ${
          followUp
            ? `<div class="followup-badge followup-${followUp.tone}"><i data-lucide="clock"></i><span>${escapeHtml(followUp.text)}</span></div>`
            : ''
        }

        <div class="kanban-card-footer">
          <span class="kanban-card-time">${escapeHtml(formatRelativeDate(doc.updatedAt || doc.createdAt) || 'Just now')}</span>
          <select
            class="kanban-move-select"
            data-move-id="${escapeHtml(doc._id)}"
            aria-label="Move ${escapeHtml(doc.title)} to status"
          >
            ${statusOptions}
          </select>
        </div>
      </article>
    `;
  }

  function renderBoard(items) {
    const columnsToRender = statusFilter ? [statusFilter] : STATUSES;
    const grouped = Object.fromEntries(STATUSES.map((s) => [s, []]));
    for (const doc of items) {
      if (grouped[doc.status]) grouped[doc.status].push(doc);
    }

    bodyEl.innerHTML = `
      <div class="kanban-board ${statusFilter ? 'kanban-single' : ''}">
        ${columnsToRender
          .map(
            (status) => `
              <section class="kanban-column" data-status="${escapeHtml(status)}">
                <header class="kanban-column-header">
                  <div class="kanban-column-title">
                    <span class="status-dot status-dot-${escapeHtml(status.toLowerCase())}"></span>
                    <span>${escapeHtml(status)}</span>
                  </div>
                  <span class="kanban-column-count">${grouped[status].length}</span>
                </header>
                <div class="kanban-column-body" data-drop-status="${escapeHtml(status)}">
                  ${
                    grouped[status].length
                      ? grouped[status].map(renderCard).join('')
                      : `<div class="kanban-empty">Drop a card here</div>`
                  }
                </div>
              </section>
            `
          )
          .join('')}
      </div>
    `;

    bodyEl.querySelectorAll('.kanban-card').forEach((card) => {
      const id = card.getAttribute('data-app-id');

      card.addEventListener('click', (e) => {
        if (e.target.closest('select, button, a')) return;
        openDrawer(id);
      });

      card.addEventListener('dragstart', (e) => {
        draggedId = id;
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
        requestAnimationFrame(() => card.classList.add('dragging'));
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        draggedId = '';
        bodyEl.querySelectorAll('.kanban-column.drag-over').forEach((col) => col.classList.remove('drag-over'));
      });
    });

    bodyEl.querySelectorAll('.kanban-column-body').forEach((zone) => {
      const col = zone.closest('.kanban-column');
      const targetStatus = zone.getAttribute('data-drop-status');

      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col?.classList.add('drag-over');
      });

      zone.addEventListener('dragleave', (e) => {
        if (!col?.contains(e.relatedTarget)) {
          col?.classList.remove('drag-over');
        }
      });

      zone.addEventListener('drop', async (e) => {
        e.preventDefault();
        col?.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/plain') || draggedId;
        if (!id || !targetStatus) return;
        await changeStatus(id, targetStatus);
      });
    });

    bodyEl.querySelectorAll('.kanban-move-select').forEach((select) => {
      select.addEventListener('change', async () => {
        const id = select.getAttribute('data-move-id');
        if (!id) return;
        await changeStatus(id, select.value);
      });
    });

    refreshIcons(bodyEl);
  }

  function renderTable(items) {
    if (!items.length) {
      renderFilteredEmpty();
      return;
    }

    const rowsHtml = items
      .map((doc) => {
        const priority = doc.priority || 'Medium';
        const followUp = getFollowUpInfo(doc.followUpDate, doc.status);
        const href = safeUrl(doc.url);
        const locParts = [doc.location, formatLabel(doc.workMode)].filter(Boolean).join(' · ');

        const statusOptions = STATUSES.map(
          (s) => `<option value="${escapeHtml(s)}" ${doc.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`
        ).join('');

        return `
          <tr data-row-id="${escapeHtml(doc._id)}">
            <td>
              <button type="button" class="tracker-table-role" data-open-id="${escapeHtml(doc._id)}">
                <span class="tracker-table-title">${escapeHtml(doc.title)}</span>
                <span class="tracker-table-company">${escapeHtml(doc.company)}</span>
              </button>
            </td>
            <td>
              <select
                class="select tracker-inline-select ${STATUS_BADGE[doc.status] || ''}"
                data-status-id="${escapeHtml(doc._id)}"
                aria-label="Status for ${escapeHtml(doc.title)}"
              >
                ${statusOptions}
              </select>
            </td>
            <td>
              <span class="priority-pill priority-${escapeHtml(priority.toLowerCase())}">
                <span class="priority-dot"></span>
                ${escapeHtml(priority)}
              </span>
            </td>
            <td class="tracker-cell-muted">${escapeHtml(locParts || '—')}</td>
            <td><span class="badge badge-neutral">${escapeHtml(doc.source || 'Manual')}</span></td>
            <td>
              ${
                followUp
                  ? `<span class="followup-badge followup-${followUp.tone}">${escapeHtml(followUp.text)}</span>`
                  : '<span class="tracker-cell-muted">—</span>'
              }
            </td>
            <td class="tracker-cell-muted">${escapeHtml(formatRelativeDate(doc.updatedAt || doc.createdAt) || '—')}</td>
            <td>
              <div class="tracker-row-actions">
                ${
                  href
                    ? `<a class="btn btn-ghost btn-icon btn-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" title="Open listing" aria-label="Open listing"><i data-lucide="external-link"></i></a>`
                    : ''
                }
                <button type="button" class="btn btn-ghost btn-icon btn-sm" data-edit-id="${escapeHtml(doc._id)}" title="Edit" aria-label="Edit"><i data-lucide="pencil"></i></button>
                <button type="button" class="btn btn-ghost btn-icon btn-sm tracker-del-btn" data-delete-id="${escapeHtml(doc._id)}" title="Delete" aria-label="Delete"><i data-lucide="trash-2"></i></button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    bodyEl.innerHTML = `
      <div class="tracker-table-wrap card">
        <table class="tracker-table">
          <thead>
            <tr>
              <th>Role &amp; Company</th>
              <th>Status</th>
              <th>Priority</th>
              <th>Location</th>
              <th>Source</th>
              <th>Follow-up</th>
              <th>Updated</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    bodyEl.querySelectorAll('[data-open-id]').forEach((btn) => {
      btn.addEventListener('click', () => openDrawer(btn.getAttribute('data-open-id')));
    });

    bodyEl.querySelectorAll('[data-status-id]').forEach((select) => {
      select.addEventListener('change', async () => {
        await changeStatus(select.getAttribute('data-status-id'), select.value);
      });
    });

    bodyEl.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = apps.find((a) => String(a._id) === btn.getAttribute('data-edit-id'));
        if (found) openAppFormModal(found);
      });
    });

    bodyEl.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => handleDelete(btn.getAttribute('data-delete-id')));
    });

    refreshIcons(bodyEl);
  }

  function renderFilteredEmpty() {
    bodyEl.innerHTML = '<div class="card"></div>';
    renderEmptyState(bodyEl.firstElementChild, {
      icon: 'search-x',
      title: 'No matching applications',
      message: 'Try adjusting your search or clearing the active filters.',
      actionLabel: 'Reset filters',
      onAction: resetFilters
    });
  }

  function renderContent() {
    if (!apps.length) {
      bodyEl.innerHTML = '<div class="card"></div>';
      renderEmptyState(bodyEl.firstElementChild, {
        icon: 'clipboard-list',
        title: 'No applications tracked yet',
        message: 'Add an application manually or save listings directly from Find Jobs.',
        actionLabel: 'Add your first application',
        onAction: () => openAppFormModal()
      });
      return;
    }

    const items = getFilteredApps();
    if (!items.length && viewMode === 'table') {
      renderFilteredEmpty();
      return;
    }

    if (viewMode === 'table') {
      renderTable(items);
    } else {
      renderBoard(items);
    }
  }

  function resetFilters() {
    statusFilter = '';
    priorityFilter = '';
    searchQuery = '';
    sortBy = 'updated';
    searchInput.value = '';
    prioritySelect.value = '';
    sortSelect.value = 'updated';
    renderSummary();
    renderContent();
  }

  async function loadApplications() {
    renderSkeleton(bodyEl, 'card', 3);
    try {
      const data = await api.get('/applications');
      apps = Array.isArray(data) ? data : [];
      renderSummary();
      renderContent();
      if (activeDrawerId) {
        const stillExists = apps.some((a) => String(a._id) === activeDrawerId);
        if (stillExists) {
          renderDrawer();
        } else {
          closeDrawer();
        }
      }
    } catch (err) {
      renderErrorState(bodyEl, {
        title: 'Could not load applications',
        message: err.message || 'Check your connection and try again.',
        onRetry: loadApplications
      });
    }
  }

  async function changeStatus(id, newStatus) {
    const idx = apps.findIndex((a) => String(a._id) === String(id));
    if (idx === -1) return;
    const prevDoc = apps[idx];
    if (prevDoc.status === newStatus) return;

    const snapshot = { ...prevDoc };
    apps[idx] = { ...prevDoc, status: newStatus, updatedAt: new Date().toISOString() };
    renderSummary();
    renderContent();

    try {
      const updated = await api.patch(`/applications/${encodeURIComponent(id)}/status`, {
        status: newStatus
      });
      apps[idx] = updated;
      renderSummary();
      renderContent();
      if (activeDrawerId === String(id)) renderDrawer();
      toast.success(`Moved to ${newStatus}.`);
    } catch (err) {
      apps[idx] = snapshot;
      renderSummary();
      renderContent();
      if (activeDrawerId === String(id)) renderDrawer();
      toast.error(err.message || 'Could not update status.');
    }
  }

  async function handleDelete(id) {
    const doc = apps.find((a) => String(a._id) === String(id));
    if (!doc) return;

    const ok = await confirmModal({
      title: 'Delete application?',
      message: `Remove "${doc.title}" at ${doc.company} from your tracker? This cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      danger: true
    });
    if (!ok) return;

    try {
      await api.delete(`/applications/${encodeURIComponent(id)}`);
      apps = apps.filter((a) => String(a._id) !== String(id));
      if (activeDrawerId === String(id)) closeDrawer();
      renderSummary();
      renderContent();
      toast.success('Application removed.');
    } catch (err) {
      toast.error(err.message || 'Could not delete application.');
    }
  }

  function openDrawer(id) {
    if (!apps.some((a) => String(a._id) === String(id))) return;
    activeDrawerId = String(id);
    renderDrawer();
    drawerBackdrop.classList.add('open');
    drawerPanel.classList.add('open');
    drawerBackdrop.setAttribute('aria-hidden', 'false');
    document.addEventListener('keydown', handleDrawerKeydown);
  }

  function closeDrawer() {
    activeDrawerId = '';
    drawerBackdrop.classList.remove('open');
    drawerPanel.classList.remove('open');
    drawerBackdrop.setAttribute('aria-hidden', 'true');
    document.removeEventListener('keydown', handleDrawerKeydown);
  }

  function handleDrawerKeydown(e) {
    if (!document.body.contains(container)) {
      document.removeEventListener('keydown', handleDrawerKeydown);
      return;
    }
    if (e.key === 'Escape' && !document.querySelector('.modal-backdrop.open')) {
      closeDrawer();
    }
  }

  function renderDrawer() {
    const doc = apps.find((a) => String(a._id) === activeDrawerId);
    if (!doc) {
      closeDrawer();
      return;
    }

    const href = safeUrl(doc.url);
    const followUp = getFollowUpInfo(doc.followUpDate, doc.status);
    const priority = doc.priority || 'Medium';
    const hasValidEmail = doc.contactEmail && isValidEmail(doc.contactEmail);
    const tags = Array.isArray(doc.tags) ? doc.tags : [];
    const activity = Array.isArray(doc.activity) ? [...doc.activity].reverse() : [];

    const statusOptions = STATUSES.map(
      (s) => `<option value="${escapeHtml(s)}" ${doc.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`
    ).join('');

    const priorityOptions = PRIORITIES.map(
      (p) => `<option value="${escapeHtml(p)}" ${priority === p ? 'selected' : ''}>${escapeHtml(p)}</option>`
    ).join('');

    drawerContent.innerHTML = `
      <div class="drawer-header">
        <div class="drawer-title-wrap">
          <div class="drawer-avatar">${escapeHtml(getInitials(doc.company || doc.title))}</div>
          <div style="min-width: 0;">
            <h3>${escapeHtml(doc.title)}</h3>
            <p>${escapeHtml(doc.company)}</p>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" id="drawerCloseBtn" aria-label="Close details">
          <i data-lucide="x"></i>
        </button>
      </div>

      <div class="drawer-body">
        <div class="drawer-quick-controls">
          <div class="form-group">
            <label class="form-label" for="drawerStatusSelect">Stage</label>
            <select id="drawerStatusSelect" class="select">${statusOptions}</select>
          </div>
          <div class="form-group">
            <label class="form-label" for="drawerPrioritySelect">Priority</label>
            <select id="drawerPrioritySelect" class="select">${priorityOptions}</select>
          </div>
        </div>

        <div class="drawer-action-row">
          ${
            href
              ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><i data-lucide="external-link"></i><span>Open listing</span></a>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" id="drawerEditBtn">
            <i data-lucide="pencil"></i>
            <span>Edit details</span>
          </button>
          <button type="button" class="btn btn-ghost btn-sm tracker-del-btn" id="drawerDeleteBtn">
            <i data-lucide="trash-2"></i>
            <span>Delete</span>
          </button>
        </div>

        <section class="drawer-section">
          <h4>Details</h4>
          <div class="detail-list">
            <div class="detail-row">
              <span class="detail-key">Source</span>
              <span class="detail-value">${escapeHtml(doc.source || 'Manual')}</span>
            </div>
            <div class="detail-row">
              <span class="detail-key">Location</span>
              <span class="detail-value">${escapeHtml(doc.location || '—')}</span>
            </div>
            <div class="detail-row">
              <span class="detail-key">Work mode</span>
              <span class="detail-value">${escapeHtml(formatLabel(doc.workMode) || '—')}</span>
            </div>
            <div class="detail-row">
              <span class="detail-key">Job type</span>
              <span class="detail-value">${escapeHtml(formatLabel(doc.jobType) || '—')}</span>
            </div>
            <div class="detail-row">
              <span class="detail-key">Compensation</span>
              <span class="detail-value">${escapeHtml(doc.salary || '—')}</span>
            </div>
            <div class="detail-row">
              <span class="detail-key">Applied date</span>
              <span class="detail-value">${escapeHtml(doc.appliedAt ? formatDate(doc.appliedAt) : '—')}</span>
            </div>
            <div class="detail-row">
              <span class="detail-key">Follow-up</span>
              <span class="detail-value">
                ${
                  doc.followUpDate
                    ? followUp
                      ? `<span class="followup-badge followup-${followUp.tone}">${escapeHtml(followUp.text)}</span>`
                      : escapeHtml(formatDate(doc.followUpDate))
                    : '—'
                }
              </span>
            </div>
            ${
              doc.contactName || hasValidEmail
                ? `
                  <div class="detail-row">
                    <span class="detail-key">Contact</span>
                    <span class="detail-value">
                      ${doc.contactName ? escapeHtml(doc.contactName) : ''}
                      ${
                        hasValidEmail
                          ? `${doc.contactName ? '<br>' : ''}<a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a>`
                          : ''
                      }
                    </span>
                  </div>
                `
                : ''
            }
          </div>
          ${
            tags.length
              ? `<div class="drawer-tags">${tags.map((t) => `<span class="badge badge-neutral">${escapeHtml(t)}</span>`).join('')}</div>`
              : ''
          }
        </section>

        <section class="drawer-section">
          <h4>Notes</h4>
          <textarea
            id="drawerNotesInput"
            class="textarea drawer-notes"
            rows="4"
            maxlength="5000"
            placeholder="Interview prep, key requirements, referral info..."
          >${escapeHtml(doc.notes || '')}</textarea>
          <div class="drawer-notes-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="drawerSaveNotesBtn">Save notes</button>
          </div>
        </section>

        <section class="drawer-section">
          <h4>Activity timeline</h4>
          <form class="drawer-activity-form" id="drawerActivityForm">
            <input
              type="text"
              id="drawerActivityInput"
              class="input"
              maxlength="500"
              placeholder="Log an update (e.g. Recruiter screen scheduled)"
              required
            />
            <button type="submit" class="btn btn-secondary btn-sm" id="drawerActivityBtn">Add</button>
          </form>

          <div class="timeline-list">
            ${
              activity.length
                ? activity
                    .map(
                      (item) => `
                        <div class="timeline-item">
                          <span class="timeline-dot timeline-dot-${escapeHtml(item.type || 'note')}"></span>
                          <div class="timeline-content">
                            <p>${escapeHtml(item.text)}</p>
                            <span>${escapeHtml(formatDate(item.createdAt))} &middot; ${escapeHtml(formatRelativeDate(item.createdAt))}</span>
                          </div>
                        </div>
                      `
                    )
                    .join('')
                : `<p class="tracker-cell-muted">No activity recorded yet.</p>`
            }
          </div>
        </section>
      </div>
    `;

    refreshIcons(drawerContent);

    drawerContent.querySelector('#drawerCloseBtn')?.addEventListener('click', closeDrawer);
    drawerContent.querySelector('#drawerEditBtn')?.addEventListener('click', () => openAppFormModal(doc));
    drawerContent.querySelector('#drawerDeleteBtn')?.addEventListener('click', () => handleDelete(doc._id));

    drawerContent.querySelector('#drawerStatusSelect')?.addEventListener('change', (e) => {
      changeStatus(doc._id, e.target.value);
    });

    drawerContent.querySelector('#drawerPrioritySelect')?.addEventListener('change', async (e) => {
      const nextPriority = e.target.value;
      try {
        const updated = await api.put(`/applications/${encodeURIComponent(doc._id)}`, {
          priority: nextPriority
        });
        const idx = apps.findIndex((a) => String(a._id) === String(doc._id));
        if (idx !== -1) apps[idx] = updated;
        renderContent();
        toast.success(`Priority set to ${nextPriority}.`);
      } catch (err) {
        toast.error(err.message || 'Could not update priority.');
      }
    });

    const saveNotesBtn = drawerContent.querySelector('#drawerSaveNotesBtn');
    const notesInput = drawerContent.querySelector('#drawerNotesInput');
    saveNotesBtn?.addEventListener('click', async () => {
      saveNotesBtn.disabled = true;
      try {
        const updated = await api.put(`/applications/${encodeURIComponent(doc._id)}`, {
          notes: notesInput.value.trim()
        });
        const idx = apps.findIndex((a) => String(a._id) === String(doc._id));
        if (idx !== -1) apps[idx] = updated;
        toast.success('Notes saved.');
      } catch (err) {
        toast.error(err.message || 'Could not save notes.');
      } finally {
        saveNotesBtn.disabled = false;
      }
    });

    const activityForm = drawerContent.querySelector('#drawerActivityForm');
    const activityInput = drawerContent.querySelector('#drawerActivityInput');
    const activityBtn = drawerContent.querySelector('#drawerActivityBtn');
    activityForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = activityInput.value.trim();
      if (!text) return;

      activityBtn.disabled = true;
      try {
        const updated = await api.post(`/applications/${encodeURIComponent(doc._id)}/activity`, {
          text
        });
        const idx = apps.findIndex((a) => String(a._id) === String(doc._id));
        if (idx !== -1) apps[idx] = updated;
        renderDrawer();
        toast.success('Update logged.');
      } catch (err) {
        toast.error(err.message || 'Could not log update.');
        activityBtn.disabled = false;
      }
    });
  }

  function openAppFormModal(existing = null) {
    const isEdit = Boolean(existing);
    const formEl = document.createElement('form');
    formEl.className = 'app-form-grid';
    formEl.noValidate = true;

    const statusOptions = STATUSES.map(
      (s) => `<option value="${escapeHtml(s)}" ${(existing?.status || 'Wishlist') === s ? 'selected' : ''}>${escapeHtml(s)}</option>`
    ).join('');

    const priorityOptions = PRIORITIES.map(
      (p) => `<option value="${escapeHtml(p)}" ${(existing?.priority || 'Medium') === p ? 'selected' : ''}>${escapeHtml(p)}</option>`
    ).join('');

    formEl.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="appTitle">Job title *</label>
        <input id="appTitle" class="input" type="text" maxlength="140" value="${escapeHtml(existing?.title || '')}" placeholder="e.g. Backend Engineer" required />
        <span class="form-error" id="errTitle"></span>
      </div>

      <div class="form-group">
        <label class="form-label" for="appCompany">Company *</label>
        <input id="appCompany" class="input" type="text" maxlength="120" value="${escapeHtml(existing?.company || '')}" placeholder="e.g. Stripe" required />
        <span class="form-error" id="errCompany"></span>
      </div>

      <div class="form-group">
        <label class="form-label" for="appStatus">Stage</label>
        <select id="appStatus" class="select">${statusOptions}</select>
      </div>

      <div class="form-group">
        <label class="form-label" for="appPriority">Priority</label>
        <select id="appPriority" class="select">${priorityOptions}</select>
      </div>

      <div class="form-group">
        <label class="form-label" for="appLocation">Location</label>
        <input id="appLocation" class="input" type="text" maxlength="120" value="${escapeHtml(existing?.location || '')}" placeholder="e.g. Bengaluru or Remote" />
      </div>

      <div class="form-group">
        <label class="form-label" for="appWorkMode">Work mode</label>
        <select id="appWorkMode" class="select">
          <option value="" ${!existing?.workMode ? 'selected' : ''}>Unspecified</option>
          <option value="remote" ${existing?.workMode === 'remote' ? 'selected' : ''}>Remote</option>
          <option value="hybrid" ${existing?.workMode === 'hybrid' ? 'selected' : ''}>Hybrid</option>
          <option value="onsite" ${existing?.workMode === 'onsite' ? 'selected' : ''}>On-site</option>
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="appJobType">Job type</label>
        <select id="appJobType" class="select">
          <option value="" ${!existing?.jobType ? 'selected' : ''}>Unspecified</option>
          <option value="full-time" ${existing?.jobType === 'full-time' ? 'selected' : ''}>Full-time</option>
          <option value="part-time" ${existing?.jobType === 'part-time' ? 'selected' : ''}>Part-time</option>
          <option value="internship" ${existing?.jobType === 'internship' ? 'selected' : ''}>Internship</option>
          <option value="contract" ${existing?.jobType === 'contract' ? 'selected' : ''}>Contract</option>
          <option value="freelance" ${existing?.jobType === 'freelance' ? 'selected' : ''}>Freelance</option>
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="appSalary">Compensation</label>
        <input id="appSalary" class="input" type="text" maxlength="80" value="${escapeHtml(existing?.salary || '')}" placeholder="e.g. ₹12–16 LPA" />
      </div>

      <div class="form-group app-form-span2">
        <label class="form-label" for="appUrl">Listing URL</label>
        <input id="appUrl" class="input" type="url" maxlength="500" value="${escapeHtml(existing?.url || '')}" placeholder="https://..." />
        <span class="form-error" id="errUrl"></span>
      </div>

      <div class="form-group">
        <label class="form-label" for="appSource">Source</label>
        <input id="appSource" class="input" type="text" maxlength="60" value="${escapeHtml(existing?.source || (isEdit ? '' : 'Manual'))}" placeholder="LinkedIn, Referral, Manual..." />
      </div>

      <div class="form-group">
        <label class="form-label" for="appTags">Tags (comma-separated)</label>
        <input id="appTags" class="input" type="text" value="${escapeHtml((existing?.tags || []).join(', '))}" placeholder="Node.js, Remote, Referral" />
      </div>

      <div class="form-group">
        <label class="form-label" for="appAppliedAt">Applied date</label>
        <input id="appAppliedAt" class="input" type="date" value="${escapeHtml(toDateInputValue(existing?.appliedAt))}" />
      </div>

      <div class="form-group">
        <label class="form-label" for="appFollowUp">Follow-up date</label>
        <input id="appFollowUp" class="input" type="date" value="${escapeHtml(toDateInputValue(existing?.followUpDate))}" />
      </div>

      <div class="form-group">
        <label class="form-label" for="appContactName">Contact name</label>
        <input id="appContactName" class="input" type="text" maxlength="100" value="${escapeHtml(existing?.contactName || '')}" placeholder="Recruiter or hiring manager" />
      </div>

      <div class="form-group">
        <label class="form-label" for="appContactEmail">Contact email</label>
        <input id="appContactEmail" class="input" type="email" maxlength="150" value="${escapeHtml(existing?.contactEmail || '')}" placeholder="name@company.com" />
        <span class="form-error" id="errEmail"></span>
      </div>

      <div class="form-group app-form-span2">
        <label class="form-label" for="appNotes">Notes</label>
        <textarea id="appNotes" class="textarea" rows="3" maxlength="5000" placeholder="Role summary, referral details, prep checklist...">${escapeHtml(existing?.notes || '')}</textarea>
      </div>
    `;

    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.gap = '8px';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = 'Cancel';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = isEdit ? 'Save changes' : 'Add application';

    footer.appendChild(cancelBtn);
    footer.appendChild(saveBtn);

    const modal = openModal({
      title: isEdit ? 'Edit application' : 'Add application',
      body: formEl,
      footer,
      size: 'lg'
    });

    const clearErrors = () => {
      formEl.querySelectorAll('.form-error').forEach((el) => {
        el.textContent = '';
      });
      formEl.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
    };

    async function handleSubmit(e) {
      if (e) e.preventDefault();
      clearErrors();

      const title = formEl.querySelector('#appTitle').value.trim();
      const company = formEl.querySelector('#appCompany').value.trim();
      const url = formEl.querySelector('#appUrl').value.trim();
      const contactEmail = formEl.querySelector('#appContactEmail').value.trim();

      let valid = true;
      if (!title) {
        formEl.querySelector('#errTitle').textContent = 'Job title is required.';
        formEl.querySelector('#appTitle').classList.add('is-invalid');
        valid = false;
      }
      if (!company) {
        formEl.querySelector('#errCompany').textContent = 'Company name is required.';
        formEl.querySelector('#appCompany').classList.add('is-invalid');
        valid = false;
      }
      if (url && !safeUrl(url)) {
        formEl.querySelector('#errUrl').textContent = 'Enter a valid http:// or https:// URL.';
        formEl.querySelector('#appUrl').classList.add('is-invalid');
        valid = false;
      }
      if (contactEmail && !isValidEmail(contactEmail)) {
        formEl.querySelector('#errEmail').textContent = 'Enter a valid email address.';
        formEl.querySelector('#appContactEmail').classList.add('is-invalid');
        valid = false;
      }
      if (!valid) return;

      const payload = {
        title,
        company,
        status: formEl.querySelector('#appStatus').value,
        priority: formEl.querySelector('#appPriority').value,
        location: formEl.querySelector('#appLocation').value.trim(),
        workMode: formEl.querySelector('#appWorkMode').value,
        jobType: formEl.querySelector('#appJobType').value,
        salary: formEl.querySelector('#appSalary').value.trim(),
        url,
        source: formEl.querySelector('#appSource').value.trim() || 'Manual',
        tags: formEl.querySelector('#appTags').value,
        appliedAt: formEl.querySelector('#appAppliedAt').value || null,
        followUpDate: formEl.querySelector('#appFollowUp').value || null,
        contactName: formEl.querySelector('#appContactName').value.trim(),
        contactEmail,
        notes: formEl.querySelector('#appNotes').value.trim()
      };

      saveBtn.disabled = true;
      try {
        if (isEdit) {
          const updated = await api.put(`/applications/${encodeURIComponent(existing._id)}`, payload);
          const idx = apps.findIndex((a) => String(a._id) === String(existing._id));
          if (idx !== -1) apps[idx] = updated;
          if (activeDrawerId === String(existing._id)) renderDrawer();
          toast.success('Application updated.');
        } else {
          const created = await api.post('/applications', payload);
          apps.unshift(created);
          toast.success('Application added.');
        }
        renderSummary();
        renderContent();
        modal.close();
      } catch (err) {
        if (err.status === 409) {
          formEl.querySelector('#errUrl').textContent = err.message || 'This URL is already tracked.';
          formEl.querySelector('#appUrl').classList.add('is-invalid');
        } else {
          toast.error(err.message || 'Could not save application.');
        }
      } finally {
        saveBtn.disabled = false;
      }
    }

    formEl.addEventListener('submit', handleSubmit);
    saveBtn.addEventListener('click', handleSubmit);
    cancelBtn.addEventListener('click', () => modal.close());

    setTimeout(() => formEl.querySelector('#appTitle')?.focus(), 30);
  }

  addBtn?.addEventListener('click', () => openAppFormModal());
  drawerBackdrop.addEventListener('click', closeDrawer);

  const onSearch = debounce(() => {
    searchQuery = searchInput.value.trim();
    renderSummary();
    renderContent();
  }, 180);
  searchInput.addEventListener('input', onSearch);

  prioritySelect.addEventListener('change', () => {
    priorityFilter = prioritySelect.value;
    renderSummary();
    renderContent();
  });

  sortSelect.addEventListener('change', () => {
    sortBy = sortSelect.value;
    renderContent();
  });

  clearBtn.addEventListener('click', resetFilters);

  viewButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-view');
      if (next !== 'board' && next !== 'table') return;
      viewMode = next;
      localStorage.setItem(VIEW_STORAGE_KEY, next);
      viewButtons.forEach((b) => b.classList.toggle('active', b.getAttribute('data-view') === next));
      renderContent();
    });
  });

  if (typeof navigate === 'function') {
    container.dataset.navReady = '1';
  }

  refreshIcons(container);
  loadApplications();
}
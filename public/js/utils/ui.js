import { escapeHtml, refreshIcons } from './dom.js';

const TOAST_ICONS = {
  success: 'check-circle-2',
  error: 'alert-circle',
  warning: 'alert-triangle',
  info: 'info'
};

function showToast(message, type = 'info', duration = 3600) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const toastEl = document.createElement('div');
  toastEl.className = `toast toast-${type}`;
  toastEl.setAttribute('role', type === 'error' ? 'alert' : 'status');

  toastEl.innerHTML = `
    <span class="toast-icon"><i data-lucide="${TOAST_ICONS[type] || 'info'}"></i></span>
    <span class="toast-msg">${escapeHtml(message)}</span>
    <button type="button" class="toast-close" aria-label="Dismiss notification">
      <i data-lucide="x"></i>
    </button>
  `;

  const dismiss = () => {
    toastEl.remove();
  };

  toastEl.querySelector('.toast-close')?.addEventListener('click', dismiss);
  root.appendChild(toastEl);
  refreshIcons(toastEl);

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
}

export const toast = {
  success: (msg, ms) => showToast(msg, 'success', ms),
  error: (msg, ms = 4800) => showToast(msg, 'error', ms),
  warning: (msg, ms = 4200) => showToast(msg, 'warning', ms),
  info: (msg, ms) => showToast(msg, 'info', ms)
};

export function openModal({ title, body, footer, size = 'md', onClose, closeOnBackdrop = true } = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return { close: () => {}, el: null };

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const dialog = document.createElement('div');
  dialog.className = `modal-dialog modal-${size}`;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const header = document.createElement('div');
  header.className = 'modal-header';
  header.innerHTML = `
    <h3 class="modal-title">${escapeHtml(title || '')}</h3>
    <button type="button" class="btn btn-ghost btn-icon btn-sm" data-modal-close aria-label="Close modal">
      <i data-lucide="x"></i>
    </button>
  `;

  const bodyEl = document.createElement('div');
  bodyEl.className = 'modal-body';
  if (body instanceof Node) {
    bodyEl.appendChild(body);
  } else if (body !== undefined && body !== null) {
    const p = document.createElement('p');
    p.textContent = String(body);
    bodyEl.appendChild(p);
  }

  dialog.appendChild(header);
  dialog.appendChild(bodyEl);

  let footerEl = null;
  if (footer instanceof Node) {
    footerEl = document.createElement('div');
    footerEl.className = 'modal-footer';
    footerEl.appendChild(footer);
    dialog.appendChild(footerEl);
  }

  backdrop.appendChild(dialog);
  root.appendChild(backdrop);
  refreshIcons(dialog);

  let closed = false;
  const close = (reason = 'programmatic') => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (typeof onClose === 'function') onClose(reason);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close('escape');
  };

  header.querySelector('[data-modal-close]')?.addEventListener('click', () => close('close-button'));
  if (closeOnBackdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close('backdrop');
    });
  }
  document.addEventListener('keydown', onKeyDown);

  return { close, el: dialog, bodyEl, footerEl };
}

export function confirmModal({
  title = 'Are you sure?',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const footer = document.createElement('div');
    footer.style.display = 'flex';
    footer.style.gap = '8px';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = cancelText;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    confirmBtn.textContent = confirmText;

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const modal = openModal({
      title,
      body: message,
      footer,
      size: 'sm',
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }
    });

    cancelBtn.addEventListener('click', () => {
      settled = true;
      modal.close('cancel');
      resolve(false);
    });

    confirmBtn.addEventListener('click', () => {
      settled = true;
      modal.close('confirm');
      resolve(true);
    });

    confirmBtn.focus();
  });
}

export function renderSkeleton(container, variant = 'list', count = 4) {
  if (!container) return;
  const items = Array.from({ length: count })
    .map(() => {
      if (variant === 'card') {
        return `
          <div class="skeleton-card">
            <div class="skeleton skeleton-line w-40"></div>
            <div class="skeleton skeleton-line w-80"></div>
            <div class="skeleton skeleton-line w-60"></div>
          </div>
        `;
      }
      return `
        <div class="skeleton-card">
          <div class="skeleton skeleton-line w-60"></div>
          <div class="skeleton skeleton-line w-100"></div>
          <div class="skeleton skeleton-line w-40"></div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `<div class="skeleton-stack">${items}</div>`;
}

export function renderEmptyState(container, { icon = 'inbox', title = 'Nothing here yet', message = '', actionLabel = '', onAction } = {}) {
  if (!container) return;
  container.innerHTML = `
    <div class="state-box">
      <div class="state-icon"><i data-lucide="${escapeHtml(icon)}"></i></div>
      <div class="state-title">${escapeHtml(title)}</div>
      ${message ? `<p class="state-message">${escapeHtml(message)}</p>` : ''}
      ${actionLabel ? `<button type="button" class="btn btn-primary btn-sm" data-state-action>${escapeHtml(actionLabel)}</button>` : ''}
    </div>
  `;
  if (actionLabel && typeof onAction === 'function') {
    container.querySelector('[data-state-action]')?.addEventListener('click', onAction);
  }
  refreshIcons(container);
}

export function renderErrorState(container, { title = 'Unable to load data', message = 'Please check your connection and try again.', retryLabel = 'Retry', onRetry } = {}) {
  if (!container) return;
  container.innerHTML = `
    <div class="state-box">
      <div class="state-icon error"><i data-lucide="alert-triangle"></i></div>
      <div class="state-title">${escapeHtml(title)}</div>
      <p class="state-message">${escapeHtml(message)}</p>
      ${typeof onRetry === 'function' ? `<button type="button" class="btn btn-secondary btn-sm" data-state-retry><i data-lucide="refresh-cw"></i><span>${escapeHtml(retryLabel)}</span></button>` : ''}
    </div>
  `;
  if (typeof onRetry === 'function') {
    container.querySelector('[data-state-retry]')?.addEventListener('click', onRetry);
  }
  refreshIcons(container);
}
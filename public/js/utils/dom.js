const ALLOWED_HTML_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'blockquote', 'code', 'pre', 'hr',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span'
]);

const DROP_HTML_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed',
  'form', 'input', 'button', 'textarea', 'select',
  'svg', 'math', 'meta', 'link', 'noscript'
]);

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeHtml(html) {
  if (!html || typeof html !== 'string') return '';

  // Decode if an API sends escaped HTML like "&lt;p&gt;" instead of "<p>"
  let input = html;
  if (!/<[a-z][\s\S]*>/i.test(input) && /&lt;\/?[a-z]/i.test(input)) {
    const decoder = document.createElement('textarea');
    decoder.innerHTML = input;
    input = decoder.value;
  }

  if (window.DOMPurify) {
    const clean = window.DOMPurify.sanitize(input, {
      ALLOWED_TAGS: [...ALLOWED_HTML_TAGS],
      ALLOWED_ATTR: ['href', 'target', 'rel']
    });
    const wrapper = document.createElement('div');
    wrapper.innerHTML = clean;
    wrapper.querySelectorAll('a').forEach((a) => {
      const href = safeUrl(a.getAttribute('href'));
      if (href) {
        a.setAttribute('href', href);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      } else {
        a.removeAttribute('href');
      }
    });
    return wrapper.innerHTML;
  }

  // Safe fallback if DOMPurify fails to load
  const doc = new DOMParser().parseFromString(input, 'text/html');
  const out = document.createElement('div');

  function cleanNode(node, parent) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName.toLowerCase();
    if (DROP_HTML_TAGS.has(tag)) return;

    if (!ALLOWED_HTML_TAGS.has(tag)) {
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

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

export function formatRelativeDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) return formatDate(date);

  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;

  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  return formatDate(date);
}

export function getInitials(name) {
  const text = String(name || '').trim();
  if (!text) return '?';
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function debounce(fn, delay = 250) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}
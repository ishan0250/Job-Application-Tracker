import { api, setUnauthorizedHandler } from './api.js';
import { clearSession, getState, setRoute, setTheme, setUser } from './state.js';
import { escapeHtml, getInitials, refreshIcons } from './utils/dom.js';
import { confirmModal, renderErrorState, toast } from './utils/ui.js';
import { renderAuthPage } from './pages/auth.js';
import { renderHomePage } from './pages/home.js';
import { renderJobsPage } from './pages/jobs.js?v=4';
import { renderTrackerPage } from './pages/tracker.js';

const appRoot = document.getElementById('app');

const NAV_ITEMS = [
  {
    path: '/home',
    label: 'Overview',
    subtitle: 'Summary of your saved applications',
    icon: 'layout-dashboard',
    render: renderHomePage
  },
  {
    path: '/jobs',
    label: 'Find Jobs',
    subtitle: 'Browse listings from public job boards',
    icon: 'search',
    render: renderJobsPage
  },
  {
    path: '/tracker',
    label: 'Tracker',
    subtitle: 'Manage your application pipeline',
    icon: 'clipboard-list',
    render: renderTrackerPage
  }
];

const ROUTE_MAP = new Map(NAV_ITEMS.map((item) => [item.path, item]));
let shellMounted = false;

function normalizeRoute() {
  const raw = window.location.hash.replace(/^#/, '').split('?')[0].trim();
  return raw || '';
}

function navigate(path) {
  const target = `#${path}`;
  if (window.location.hash === target) {
    handleRoute();
  } else {
    window.location.hash = target;
  }
}

async function toggleTheme() {
  const current = getState().theme;
  const next = setTheme(current === 'dark' ? 'light' : 'dark');
  updateThemeIcons();

  if (getState().token) {
    try {
      await api.patch('/auth/theme', { theme: next });
      const user = getState().user;
      if (user) setUser({ ...user, theme: next });
    } catch {
      // keep local preference even if background sync fails
    }
  }
  return next;
}

function updateThemeIcons() {
  const iconName = getState().theme === 'dark' ? 'sun' : 'moon';
  const topbarThemeBtn = document.getElementById('topbarThemeBtn');
  if (topbarThemeBtn) {
    topbarThemeBtn.innerHTML = `<i data-lucide="${iconName}"></i>`;
    refreshIcons(topbarThemeBtn);
  }
}

async function handleLogout({ askConfirmation = true, message = '' } = {}) {
  if (askConfirmation) {
    const ok = await confirmModal({
      title: 'Sign out?',
      message: 'You will need to sign in again to access your workspace.',
      confirmText: 'Sign Out',
      cancelText: 'Cancel',
      danger: true
    });
    if (!ok) return;
  }

  clearSession();
  shellMounted = false;
  if (message) {
    toast.warning(message);
  } else {
    toast.info('Signed out.');
  }
  navigate('/login');
}

function mountShell() {
  const { user, theme } = getState();
  const displayName = user?.name || 'Member';
  const displayEmail = user?.email || '';
  const initials = getInitials(displayName);

  const navHtml = NAV_ITEMS.map(
    (item) => `
      <a class="nav-link" href="#${escapeHtml(item.path)}" data-nav-path="${escapeHtml(item.path)}">
        <i data-lucide="${escapeHtml(item.icon)}"></i>
        <span>${escapeHtml(item.label)}</span>
      </a>
    `
  ).join('');

  appRoot.innerHTML = `
    <div class="app-shell" id="appShell">
      <div class="sidebar-backdrop" id="sidebarBackdrop"></div>

      <aside class="sidebar" aria-label="Main navigation">
        <div class="sidebar-header">
          <a href="#/home" class="brand">
            <span class="brand-mark"><i data-lucide="briefcase-business"></i></span>
            <span>JobTracker</span>
          </a>
          <button type="button" class="btn btn-ghost btn-icon btn-sm sidebar-close" id="sidebarCloseBtn" aria-label="Close menu">
            <i data-lucide="x"></i>
          </button>
        </div>

        <nav class="sidebar-nav">
          <div class="nav-section-label">Workspace</div>
          ${navHtml}
        </nav>

        <div class="sidebar-footer">
          <div class="sidebar-user">
            <div class="avatar">${escapeHtml(initials)}</div>
            <div class="sidebar-user-meta">
              <div class="sidebar-user-name">${escapeHtml(displayName)}</div>
              <div class="sidebar-user-email">${escapeHtml(displayEmail)}</div>
            </div>
          </div>
        </div>
      </aside>

      <div class="main-wrapper">
        <header class="topbar">
          <div class="topbar-left">
            <button type="button" class="btn btn-ghost btn-icon topbar-menu-btn" id="sidebarOpenBtn" aria-label="Open menu">
              <i data-lucide="menu"></i>
            </button>
            <div class="topbar-heading">
              <div class="topbar-title" id="topbarTitle">Overview</div>
              <div class="topbar-subtitle" id="topbarSubtitle"></div>
            </div>
          </div>

          <div class="topbar-right">
            <div class="topbar-actions" id="topbarActions"></div>

            <button
              type="button"
              class="btn btn-ghost btn-icon"
              id="topbarThemeBtn"
              aria-label="Toggle color theme"
              title="Toggle light/dark mode"
            >
              <i data-lucide="${theme === 'dark' ? 'sun' : 'moon'}"></i>
            </button>

            <div class="dropdown" id="userDropdown">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                id="userMenuBtn"
                aria-haspopup="menu"
                aria-expanded="false"
                style="padding: 0 8px 0 4px;"
              >
                <span class="avatar" style="width: 28px; height: 28px; font-size: 11px;">${escapeHtml(initials)}</span>
                <span class="sr-only">Account menu</span>
                <i data-lucide="chevron-down" style="width: 14px; height: 14px;"></i>
              </button>
              <div class="dropdown-menu" role="menu">
                <div class="dropdown-header">
                  <div class="sidebar-user-name">${escapeHtml(displayName)}</div>
                  <div class="sidebar-user-email">${escapeHtml(displayEmail)}</div>
                </div>
                <button type="button" class="dropdown-item" id="dropdownThemeBtn" role="menuitem">
                  <i data-lucide="palette"></i>
                  <span>Switch Theme</span>
                </button>
                <button type="button" class="dropdown-item danger" id="dropdownLogoutBtn" role="menuitem">
                  <i data-lucide="log-out"></i>
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        </header>

        <main class="main-content" id="pageContent" tabindex="-1"></main>
      </div>
    </div>
  `;

  const shell = document.getElementById('appShell');
  const closeSidebar = () => shell?.classList.remove('sidebar-open');
  const openSidebar = () => shell?.classList.add('sidebar-open');

  document.getElementById('sidebarOpenBtn')?.addEventListener('click', openSidebar);
  document.getElementById('sidebarCloseBtn')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeSidebar);

  document.getElementById('topbarThemeBtn')?.addEventListener('click', toggleTheme);
  document.getElementById('dropdownThemeBtn')?.addEventListener('click', () => {
    toggleTheme();
    document.getElementById('userDropdown')?.classList.remove('open');
  });

  document.getElementById('dropdownLogoutBtn')?.addEventListener('click', () => {
    document.getElementById('userDropdown')?.classList.remove('open');
    handleLogout({ askConfirmation: true });
  });

  const userDropdown = document.getElementById('userDropdown');
  const userMenuBtn = document.getElementById('userMenuBtn');
  userMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = userDropdown.classList.toggle('open');
    userMenuBtn.setAttribute('aria-expanded', String(isOpen));
  });

  document.addEventListener('click', (e) => {
    if (userDropdown && !userDropdown.contains(e.target)) {
      userDropdown.classList.remove('open');
      userMenuBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  document.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', closeSidebar);
  });

  shellMounted = true;
  refreshIcons(appRoot);
}

function handleRoute() {
  const path = normalizeRoute();
  const isAuthed = Boolean(getState().token && getState().user);
  const isAuthRoute = path === '/login' || path === '/register';

  if (!isAuthed) {
    shellMounted = false;
    if (!isAuthRoute) {
      window.history.replaceState(null, '', '#/login');
    }
    setRoute(path === '/register' ? '/register' : '/login');
    renderAuthPage(appRoot, {
      mode: path === '/register' ? 'register' : 'login',
      onAuthenticated: () => navigate('/home'),
      onToggleTheme: toggleTheme
    });
    return;
  }

  if (isAuthRoute || !ROUTE_MAP.has(path)) {
    window.history.replaceState(null, '', '#/home');
    setRoute('/home');
  } else {
    setRoute(path);
  }

  if (!shellMounted) {
    mountShell();
  }

  const activeRoute = ROUTE_MAP.get(getState().route) || NAV_ITEMS[0];
  document.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.getAttribute('data-nav-path') === activeRoute.path);
  });

  const titleEl = document.getElementById('topbarTitle');
  const subtitleEl = document.getElementById('topbarSubtitle');
  const actionsEl = document.getElementById('topbarActions');
  const pageContent = document.getElementById('pageContent');

  if (titleEl) titleEl.textContent = activeRoute.label;
  if (subtitleEl) subtitleEl.textContent = activeRoute.subtitle || '';
  if (actionsEl) actionsEl.innerHTML = '';

  if (pageContent) {
    pageContent.innerHTML = '';
    activeRoute.render(pageContent, { actionsEl, navigate });
  }
}

async function bootstrap() {
  setTheme(getState().theme);

  setUnauthorizedHandler((msg) => {
    clearSession();
    shellMounted = false;
    toast.warning(msg || 'Your session has expired. Please sign in again.');
    navigate('/login');
  });

  if (getState().token) {
    appRoot.innerHTML = `
      <div class="boot-screen">
        <span class="spinner spinner-lg" aria-hidden="true"></span>
        <span>Loading your workspace...</span>
      </div>
    `;

    try {
      const data = await api.get('/auth/me');
      setUser(data.user);
      if (data.user?.theme) {
        setTheme(data.user.theme);
      }
    } catch (err) {
      if (err.status !== 401) {
        renderErrorState(appRoot, {
          title: 'Could not reach server',
          message: err.message || 'Check that the server and database are running, then retry.',
          onRetry: bootstrap
        });
        return;
      }
    }
  }

  window.addEventListener('hashchange', handleRoute);
  handleRoute();
}

bootstrap();
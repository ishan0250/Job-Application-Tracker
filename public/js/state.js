function loadUser() {
  try {
    return JSON.parse(localStorage.getItem('jt_user'));
  } catch {
    return null;
  }
}

export function getInitialTheme() {
  const saved = localStorage.getItem('jt_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const state = {
  token: localStorage.getItem('token') || '',
  user: loadUser(),
  theme: getInitialTheme(),
  route: ''
};

export function getState() {
  return state;
}

export function setToken(token) {
  state.token = token || '';
  if (state.token) {
    localStorage.setItem('token', state.token);
  } else {
    localStorage.removeItem('token');
  }
}

export function setUser(user) {
  state.user = user || null;
  if (user) {
    localStorage.setItem('jt_user', JSON.stringify(user));
    localStorage.setItem('userName', user.name || '');
  } else {
    localStorage.removeItem('jt_user');
    localStorage.removeItem('userName');
  }
}

export function clearSession() {
  setToken('');
  setUser(null);
}

export function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  state.theme = next;
  localStorage.setItem('jt_theme', next);
  document.documentElement.setAttribute('data-theme', next);
  return next;
}

export function setRoute(route) {
  state.route = route;
}
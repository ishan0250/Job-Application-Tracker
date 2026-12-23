import { api } from '../api.js';
import { getState, setTheme, setToken, setUser } from '../state.js';
import { escapeHtml, refreshIcons } from '../utils/dom.js';
import { toast } from '../utils/ui.js';

export function renderAuthPage(container, { mode = 'login', onAuthenticated, onToggleTheme }) {
  let activeMode = mode === 'register' ? 'register' : 'login';
  const theme = getState().theme;

  container.innerHTML = `
    <div class="auth-page">
      <section class="auth-side" aria-hidden="true">
        <div class="auth-side-brand">
          <span class="brand-mark"><i data-lucide="briefcase-business"></i></span>
          <span>JobTracker</span>
        </div>

        <div class="auth-side-body">
          <h1>Keep your job search organized.</h1>
          <p>
            Search live listings from public job boards, save roles you apply to,
            and keep notes, interviews, and follow-ups in one place.
          </p>
          <ul class="auth-checklist">
            <li><i data-lucide="check"></i><span>Browse and filter jobs from Remotive and Arbeitnow</span></li>
            <li><i data-lucide="check"></i><span>Track status from Wishlist through Interview and Offer</span></li>
            <li><i data-lucide="check"></i><span>Keep interview dates, reminders, and resume links together</span></li>
          </ul>
        </div>

        <div class="auth-side-footer">
          &copy; 2026 JobTracker
        </div>
      </section>

      <section class="auth-panel">
        <button
          type="button"
          class="btn btn-secondary btn-icon auth-theme-toggle"
          id="authThemeBtn"
          aria-label="Toggle color theme"
          title="Toggle light/dark mode"
        >
          <i data-lucide="${theme === 'dark' ? 'sun' : 'moon'}"></i>
        </button>

        <div class="auth-mobile-brand">
          <span class="brand-mark"><i data-lucide="briefcase-business"></i></span>
          <span>JobTracker</span>
        </div>

        <div class="auth-card">
          <div class="auth-card-header">
            <h2 id="authHeading"></h2>
            <p id="authSubheading"></p>
          </div>

          <div class="segmented" role="tablist">
            <button type="button" class="segmented-btn" id="tabLogin" role="tab">Sign In</button>
            <button type="button" class="segmented-btn" id="tabRegister" role="tab">Register</button>
          </div>

          <form class="auth-form" id="authForm" novalidate>
            <div id="authErrorBanner"></div>

            <div class="form-group" id="nameFieldGroup">
              <label class="form-label" for="authName">Full name</label>
              <div class="input-group">
                <i class="input-icon-left" data-lucide="user"></i>
                <input id="authName" class="input has-left-icon" type="text" name="name" autocomplete="name" placeholder="Your name" />
              </div>
              <span class="form-error" id="nameError"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="authEmail">Email</label>
              <div class="input-group">
                <i class="input-icon-left" data-lucide="mail"></i>
                <input id="authEmail" class="input has-left-icon" type="email" name="email" autocomplete="email" placeholder="you@example.com" required />
              </div>
              <span class="form-error" id="emailError"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="authPassword">Password</label>
              <div class="input-group">
                <i class="input-icon-left" data-lucide="lock"></i>
                <input id="authPassword" class="input has-left-icon has-right-btn" type="password" name="password" autocomplete="current-password" placeholder="Enter password" required />
                <button type="button" class="input-right-btn" id="togglePasswordBtn" aria-label="Show password">
                  <i data-lucide="eye"></i>
                </button>
              </div>
              <span class="form-hint" id="passwordHint"></span>
              <span class="form-error" id="passwordError"></span>
            </div>

            <button type="submit" class="btn btn-primary btn-lg btn-block" id="authSubmitBtn"></button>
          </form>

          <p class="auth-footer-text" id="authFooterText"></p>
        </div>
      </section>
    </div>
  `;

  const heading = container.querySelector('#authHeading');
  const subheading = container.querySelector('#authSubheading');
  const tabLogin = container.querySelector('#tabLogin');
  const tabRegister = container.querySelector('#tabRegister');
  const nameGroup = container.querySelector('#nameFieldGroup');
  const nameInput = container.querySelector('#authName');
  const emailInput = container.querySelector('#authEmail');
  const passwordInput = container.querySelector('#authPassword');
  const passwordHint = container.querySelector('#passwordHint');
  const submitBtn = container.querySelector('#authSubmitBtn');
  const footerText = container.querySelector('#authFooterText');
  const errorBanner = container.querySelector('#authErrorBanner');
  const nameError = container.querySelector('#nameError');
  const emailError = container.querySelector('#emailError');
  const passwordError = container.querySelector('#passwordError');
  const form = container.querySelector('#authForm');
  const togglePwdBtn = container.querySelector('#togglePasswordBtn');
  const themeBtn = container.querySelector('#authThemeBtn');

  function clearErrors() {
    errorBanner.innerHTML = '';
    nameError.textContent = '';
    emailError.textContent = '';
    passwordError.textContent = '';
    nameInput.classList.remove('is-invalid');
    emailInput.classList.remove('is-invalid');
    passwordInput.classList.remove('is-invalid');
  }

  function showError(msg) {
    errorBanner.innerHTML = `
      <div class="banner banner-danger" role="alert">
        <i data-lucide="alert-circle"></i>
        <span>${escapeHtml(msg)}</span>
      </div>
    `;
    refreshIcons(errorBanner);
  }

  function applyMode(nextMode) {
    activeMode = nextMode;
    clearErrors();
    const isReg = activeMode === 'register';

    tabLogin.classList.toggle('active', !isReg);
    tabRegister.classList.toggle('active', isReg);
    heading.textContent = isReg ? 'Create an account' : 'Sign in';
    subheading.textContent = isReg ? 'Set up your account to start saving jobs.' : 'Enter your email and password.';
    nameGroup.style.display = isReg ? 'flex' : 'none';
    passwordInput.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    passwordHint.textContent = isReg ? 'At least 6 characters.' : '';
    submitBtn.textContent = isReg ? 'Create Account' : 'Sign In';

    footerText.innerHTML = isReg
      ? 'Already have an account? <a href="#/login">Sign in</a>'
      : 'Need an account? <a href="#/register">Register</a>';

    const targetHash = isReg ? '#/register' : '#/login';
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }

  tabLogin.addEventListener('click', () => applyMode('login'));
  tabRegister.addEventListener('click', () => applyMode('register'));

  themeBtn.addEventListener('click', () => {
    const next = onToggleTheme();
    themeBtn.innerHTML = `<i data-lucide="${next === 'dark' ? 'sun' : 'moon'}"></i>`;
    refreshIcons(themeBtn);
  });

  let showPwd = false;
  togglePwdBtn.addEventListener('click', () => {
    showPwd = !showPwd;
    passwordInput.type = showPwd ? 'text' : 'password';
    togglePwdBtn.innerHTML = `<i data-lucide="${showPwd ? 'eye-off' : 'eye'}"></i>`;
    refreshIcons(togglePwdBtn);
  });

  [nameInput, emailInput, passwordInput].forEach((input) => {
    input.addEventListener('input', () => {
      input.classList.remove('is-invalid');
      if (input === nameInput) nameError.textContent = '';
      if (input === emailInput) emailError.textContent = '';
      if (input === passwordInput) passwordError.textContent = '';
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();

    const name = nameInput.value.trim();
    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;
    const isReg = activeMode === 'register';

    let ok = true;
    if (isReg && name.length < 2) {
      nameError.textContent = 'Enter at least 2 characters.';
      nameInput.classList.add('is-invalid');
      ok = false;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      emailError.textContent = 'Enter a valid email address.';
      emailInput.classList.add('is-invalid');
      ok = false;
    }
    if (password.length < (isReg ? 6 : 1)) {
      passwordError.textContent = isReg ? 'Password must be at least 6 characters.' : 'Enter your password.';
      passwordInput.classList.add('is-invalid');
      ok = false;
    }
    if (!ok) return;

    const btnText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span><span>${isReg ? 'Creating...' : 'Signing in...'}</span>`;

    try {
      const endpoint = isReg ? '/auth/register' : '/auth/login';
      const body = isReg ? { name, email, password } : { email, password };
      const data = await api.post(endpoint, body, { skipAuthHandler: true });

      setToken(data.token);
      setUser(data.user || { name: data.name || name, email, theme: getState().theme });
      if (data.user?.theme) setTheme(data.user.theme);

      toast.success(isReg ? 'Account created.' : `Signed in as ${data.user?.name || data.name || email}`);
      onAuthenticated();
    } catch (err) {
      showError(err.message || 'Sign in failed.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = btnText;
    }
  });

  applyMode(activeMode);
  refreshIcons(container);
}
let isRegisterMode = false;
let selectedJob = null;
let savedApps = [];

// Helper to get token
function getToken() {
  return localStorage.getItem('token');
}

// Setup top navbar based on login state
function setupNav() {
  const navLinks = document.getElementById('navLinks');
  if (!navLinks) return;

  const user = JSON.parse(localStorage.getItem('user') || 'null');
  if (getToken() && user) {
    navLinks.innerHTML = `
      <a href="index.html">Find Jobs</a>
      <a href="dashboard.html">My Dashboard</a>
      <span style="margin-left:16px; font-size:13px; color:#9ca3af;">Hi, ${user.name}</span>
      <button onclick="logout()">Logout</button>
    `;
  } else {
    navLinks.innerHTML = `
      <a href="index.html">Find Jobs</a>
      <a href="dashboard.html">My Dashboard</a>
      <a href="auth.html">Login</a>
    `;
  }
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'index.html';
}

// ---------- AUTH PAGE ----------
function toggleAuthMode() {
  isRegisterMode = !isRegisterMode;
  document.getElementById('authTitle').innerText = isRegisterMode ? 'Register' : 'Login';
  document.getElementById('authSubmitBtn').innerText = isRegisterMode ? 'Create Account' : 'Login';
  document.getElementById('nameGroup').style.display = isRegisterMode ? 'block' : 'none';
  document.getElementById('toggleText').innerText = isRegisterMode ? 'Already have an account?' : "Don't have an account?";
  document.getElementById('toggleLink').innerText = isRegisterMode ? 'Login' : 'Register';
  document.getElementById('authMsg').innerText = '';
}

async function submitAuth() {
  const name = document.getElementById('nameInput').value.trim();
  const email = document.getElementById('emailInput').value.trim();
  const password = document.getElementById('passwordInput').value;
  const msg = document.getElementById('authMsg');

  const endpoint = isRegisterMode ? '/api/auth/register' : '/api/auth/login';
  const body = isRegisterMode ? { name, email, password } : { email, password };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    const data = await res.json();
    if (!res.ok) {
      msg.innerText = data.message || 'Something went wrong';
      return;
    }

    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    window.location.href = 'dashboard.html';
  } catch (err) {
    msg.innerText = 'Could not connect to server';
  }
}

// ---------- JOBS PAGE ----------
async function loadJobs() {
  const search = document.getElementById('searchInput').value.trim();
  const location = document.getElementById('locationInput').value.trim();
  const type = document.getElementById('typeSelect').value;
  const list = document.getElementById('jobsList');

  list.innerHTML = '<p>Loading live jobs...</p>';

  const params = new URLSearchParams({ search, location, type });

  try {
    const res = await fetch('/api/jobs?' + params.toString());
    const jobs = await res.json();

    if (!jobs.length) {
      list.innerHTML = '<p>No matching jobs found. Try different filters.</p>';
      return;
    }

    list.innerHTML = jobs.map((job, idx) => `
      <div class="job-card">
        <div>
          <h3>${escapeHtml(job.title)}</h3>
          <p><strong>${escapeHtml(job.company)}</strong></p>
          <p>${escapeHtml(job.location)}</p>
          <span class="job-badge">${escapeHtml(job.jobType)}</span>
          <span class="job-badge" style="background:#f3f4f6; color:#374151;">${escapeHtml(job.source)}</span>
        </div>
        <div class="card-actions">
          <button class="btn" onclick='handleApply(${JSON.stringify(job).replace(/'/g, "&#39;")})'>Apply</button>
          <button class="btn btn-secondary" onclick='quickSaveWishlist(${JSON.stringify(job).replace(/'/g, "&#39;")})'>Wishlist</button>
        </div>
      </div>
    `).join('');
  } catch (err) {
    list.innerHTML = '<p>Error loading jobs. Please try again.</p>';
  }
}

function handleApply(job) {
  // Open employer's real application link in new tab
  window.open(job.url, '_blank');

  if (!getToken()) {
    alert('Tip: Login to save this job to your tracker!');
    return;
  }

  selectedJob = job;
  document.getElementById('modalText').innerText =
    `We opened "${job.title}" at ${job.company}. Do you want to save it to your tracker?`;
  document.getElementById('applyModal').style.display = 'flex';
}

function closeModal() {
  document.getElementById('applyModal').style.display = 'none';
  selectedJob = null;
}

async function saveFromModal(status) {
  if (!selectedJob) return;

  await saveApplication({
    jobTitle: selectedJob.title,
    company: selectedJob.company,
    location: selectedJob.location,
    jobType: selectedJob.jobType,
    applyUrl: selectedJob.url,
    source: selectedJob.source,
    status: status
  });

  closeModal();
  alert(`Saved as ${status}!`);
}

async function quickSaveWishlist(job) {
  if (!getToken()) {
    window.location.href = 'auth.html';
    return;
  }
  await saveApplication({
    jobTitle: job.title,
    company: job.company,
    location: job.location,
    jobType: job.jobType,
    applyUrl: job.url,
    source: job.source,
    status: 'Wishlist'
  });
  alert('Added to Wishlist!');
}

async function saveApplication(payload) {
  try {
    const res = await fetch('/api/applications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + getToken()
      },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (err) {
    console.log('Save error:', err);
  }
}

// ---------- DASHBOARD PAGE ----------
async function loadDashboard() {
  if (!getToken()) {
    window.location.href = 'auth.html';
    return;
  }

  try {
    const res = await fetch('/api/applications', {
      headers: { 'Authorization': 'Bearer ' + getToken() }
    });

    if (res.status === 401) {
      logout();
      return;
    }

    savedApps = await res.json();
    renderDashboard();
  } catch (err) {
    document.getElementById('appsTableBody').innerHTML =
      '<tr><td colspan="6">Failed to load applications.</td></tr>';
  }
}

function renderDashboard() {
  const query = (document.getElementById('dashSearch').value || '').toLowerCase();

  // update status counts
  document.getElementById('countTotal').innerText = savedApps.length;
  document.getElementById('countWishlist').innerText = savedApps.filter(a => a.status === 'Wishlist').length;
  document.getElementById('countApplied').innerText = savedApps.filter(a => a.status === 'Applied').length;
  document.getElementById('countInterview').innerText = savedApps.filter(a => a.status === 'Interview').length;
  document.getElementById('countOffer').innerText = savedApps.filter(a => a.status === 'Offer').length;
  document.getElementById('countRejected').innerText = savedApps.filter(a => a.status === 'Rejected').length;

  const filtered = savedApps.filter(a =>
    a.jobTitle.toLowerCase().includes(query) ||
    a.company.toLowerCase().includes(query)
  );

  const tbody = document.getElementById('appsTableBody');
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="6">No applications saved yet.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(app => `
    <tr>
      <td>
        ${app.applyUrl ? `<a href="${escapeHtml(app.applyUrl)}" target="_blank">${escapeHtml(app.jobTitle)}</a>` : escapeHtml(app.jobTitle)}
      </td>
      <td>${escapeHtml(app.company)}</td>
      <td>${escapeHtml(app.location)}</td>
      <td>
        <select onchange="updateApp('${app._id}', this.value, undefined)">
          ${['Wishlist', 'Applied', 'Interview', 'Offer', 'Rejected'].map(st =>
            `<option value="${st}" ${app.status === st ? 'selected' : ''}>${st}</option>`
          ).join('')}
        </select>
      </td>
      <td>
        <input type="text" value="${escapeHtml(app.notes || '')}" placeholder="Add note..."
          onblur="updateApp('${app._id}', undefined, this.value)">
      </td>
      <td>
        <button class="btn btn-danger" style="padding:5px 10px; font-size:12px;" onclick="deleteApp('${app._id}')">Delete</button>
      </td>
    </tr>
  `).join('');
}

async function updateApp(id, status, notes) {
  const body = {};
  if (status !== undefined) body.status = status;
  if (notes !== undefined) body.notes = notes;

  try {
    const res = await fetch('/api/applications/' + id, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + getToken()
      },
      body: JSON.stringify(body)
    });

    const updated = await res.json();
    savedApps = savedApps.map(a => a._id === id ? updated : a);
    renderDashboard();
  } catch (err) {
    alert('Could not update application');
  }
}

async function deleteApp(id) {
  if (!confirm('Remove this application?')) return;

  try {
    await fetch('/api/applications/' + id, {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer ' + getToken() }
    });
    savedApps = savedApps.filter(a => a._id !== id);
    renderDashboard();
  } catch (err) {
    alert('Could not delete application');
  }
}

function showManualForm() {
  document.getElementById('manualForm').style.display = 'block';
}
function hideManualForm() {
  document.getElementById('manualForm').style.display = 'none';
}

async function addManualApp() {
  const jobTitle = document.getElementById('mTitle').value.trim();
  const company = document.getElementById('mCompany').value.trim();
  const location = document.getElementById('mLocation').value.trim() || 'Remote';
  const applyUrl = document.getElementById('mUrl').value.trim();
  const status = document.getElementById('mStatus').value;

  if (!jobTitle || !company) {
    alert('Job title and company are required');
    return;
  }

  const saved = await saveApplication({ jobTitle, company, location, applyUrl, status, source: 'Manual' });
  if (saved && saved._id) {
    savedApps.unshift(saved);
    renderDashboard();
    hideManualForm();
    document.getElementById('mTitle').value = '';
    document.getElementById('mCompany').value = '';
    document.getElementById('mLocation').value = '';
    document.getElementById('mUrl').value = '';
  }
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
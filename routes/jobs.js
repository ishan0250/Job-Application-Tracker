const express = require('express');
const User = require('../models/User');
const auth = require('../middleware/auth');
const { isValidHttpUrl, isValidObjectId, cleanString } = require('../utils/validate');

const router = express.Router();

const REMOTIVE_URL = 'https://remotive.com/api/remote-jobs?limit=100';
const ARBEITNOW_URL = 'https://www.arbeitnow.com/api/job-board-api';
const CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours
const REFRESH_COOLDOWN_MS = 2 * 60 * 1000; // avoid hammering public APIs

const DATE_WINDOWS_MS = {
  '24h': 24 * 60 * 60 * 1000,
  '3d': 3 * 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000
};

const cache = {
  jobs: [],
  sources: [],
  fetchedAt: 0
};

let activeFetch = null;

function normalizeType(value) {
  if (!value) return '';
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
}

function toIsoFromDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toIsoFromUnixSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  // Arbeitnow returns created_at in Unix seconds, not milliseconds
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of tags) {
    const tag = cleanString(String(raw || ''), 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 10) break;
  }
  return out;
}

async function fetchJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeRemotive(payload) {
  const rawJobs = Array.isArray(payload?.jobs) ? payload.jobs : [];
  const normalized = [];

  for (const job of rawJobs) {
    const url = isValidHttpUrl(job?.url) ? job.url.trim() : '';
    if (!url) continue;

    const rawLogo = job.company_logo || job.company_logo_url || '';
    const logo = isValidHttpUrl(rawLogo) ? rawLogo.trim() : '';

    normalized.push({
      id: `remotive-${job.id}`,
      title: cleanString(job.title, 200),
      company: cleanString(job.company_name, 140),
      logo,
      location: cleanString(job.candidate_required_location, 120),
      category: cleanString(job.category, 80),
      type: normalizeType(job.job_type),
      workMode: 'remote',
      salary: cleanString(job.salary, 100),
      tags: cleanTags(job.tags),
      postedAt: toIsoFromDate(job.publication_date),
      description: typeof job.description === 'string' ? job.description : '',
      url,
      source: 'Remotive'
    });
  }

  return normalized;
}

function normalizeArbeitnow(payload) {
  const rawJobs = Array.isArray(payload?.data) ? payload.data : [];
  const normalized = [];

  for (let i = 0; i < rawJobs.length; i += 1) {
    const job = rawJobs[i];
    const url = isValidHttpUrl(job?.url) ? job.url.trim() : '';
    if (!url) continue;

    const tags = cleanTags(job.tags);
    const category = tags.find((tag) => tag.toLowerCase() !== 'remote') || '';
    const firstType = Array.isArray(job.job_types) && job.job_types.length > 0 ? job.job_types[0] : '';

    let workMode = '';
    if (job.remote === true) workMode = 'remote';
    else if (job.remote === false) workMode = 'onsite';

    const slug = cleanString(job.slug, 120) || String(i);

    normalized.push({
      id: `arbeitnow-${slug}`,
      title: cleanString(job.title, 200),
      company: cleanString(job.company_name, 140),
      logo: '',
      location: cleanString(job.location, 120),
      category,
      type: normalizeType(firstType),
      workMode,
      salary: '',
      tags,
      postedAt: toIsoFromUnixSeconds(job.created_at),
      description: typeof job.description === 'string' ? job.description : '',
      url,
      source: 'Arbeitnow'
    });
  }

  return normalized;
}

function dedupeJobs(jobs) {
  const seen = new Set();
  const out = [];
  for (const job of jobs) {
    const key = job.url.toLowerCase().replace(/\/+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(job);
  }
  return out;
}

async function refreshJobsCache() {
  if (activeFetch) return activeFetch;

  activeFetch = (async () => {
    const [remotiveResult, arbeitnowResult] = await Promise.allSettled([
      fetchJson(REMOTIVE_URL),
      fetchJson(ARBEITNOW_URL)
    ]);

    const combined = [];
    const sources = [];

    if (remotiveResult.status === 'fulfilled') {
      const jobs = normalizeRemotive(remotiveResult.value);
      combined.push(...jobs);
      sources.push({ name: 'Remotive', url: 'https://remotive.com', ok: true, count: jobs.length });
    } else {
      console.error('Remotive fetch failed:', remotiveResult.reason?.message || remotiveResult.reason);
      sources.push({ name: 'Remotive', url: 'https://remotive.com', ok: false, count: 0 });
    }

    if (arbeitnowResult.status === 'fulfilled') {
      const jobs = normalizeArbeitnow(arbeitnowResult.value);
      combined.push(...jobs);
      sources.push({ name: 'Arbeitnow', url: 'https://www.arbeitnow.com', ok: true, count: jobs.length });
    } else {
      console.error('Arbeitnow fetch failed:', arbeitnowResult.reason?.message || arbeitnowResult.reason);
      sources.push({ name: 'Arbeitnow', url: 'https://www.arbeitnow.com', ok: false, count: 0 });
    }

    const succeeded = sources.some((s) => s.ok);
    if (!succeeded) {
      if (cache.jobs.length > 0) {
        return { stale: true, warning: 'Live job boards are unreachable right now. Showing cached listings.' };
      }
      const err = new Error('Could not load jobs from Remotive or Arbeitnow. Please try again.');
      err.statusCode = 502;
      throw err;
    }

    cache.jobs = dedupeJobs(combined);
    cache.sources = sources;
    cache.fetchedAt = Date.now();

    const failedNames = sources.filter((s) => !s.ok).map((s) => s.name);
    const warning = failedNames.length
      ? `${failedNames.join(' and ')} could not be reached right now. Showing available listings.`
      : '';

    return { stale: false, warning };
  })().finally(() => {
    activeFetch = null;
  });

  return activeFetch;
}

function buildFacets(jobs) {
  const categories = new Set();
  const types = new Set();
  const workModes = new Set();
  const sources = new Set();

  for (const job of jobs) {
    if (job.category) categories.add(job.category);
    if (job.type) types.add(job.type);
    if (job.workMode) workModes.add(job.workMode);
    if (job.source) sources.add(job.source);
  }

  return {
    categories: [...categories].sort((a, b) => a.localeCompare(b)),
    types: [...types].sort((a, b) => a.localeCompare(b)),
    workModes: [...workModes].sort((a, b) => a.localeCompare(b)),
    sources: [...sources].sort((a, b) => a.localeCompare(b))
  };
}

function filterAndSortJobs(jobs, query) {
  const q = cleanString(query.q, 120).toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  const location = cleanString(query.location, 100).toLowerCase();
  const category = cleanString(query.category, 80).toLowerCase();
  const type = normalizeType(cleanString(query.type, 40));
  const workMode = cleanString(query.workMode, 30).toLowerCase();
  const source = cleanString(query.source, 40).toLowerCase();
  const datePosted = cleanString(query.datePosted, 10);
  const windowMs = DATE_WINDOWS_MS[datePosted] || 0;
  const cutoff = windowMs ? Date.now() - windowMs : 0;

  const filtered = jobs.filter((job) => {
    if (terms.length) {
      const haystack = [job.title, job.company, job.location, job.category, ...job.tags]
        .join(' ')
        .toLowerCase();
      if (!terms.every((term) => haystack.includes(term))) return false;
    }

    if (location && !(job.location || '').toLowerCase().includes(location)) {
      return false;
    }

    if (category && (job.category || '').toLowerCase() !== category) {
      return false;
    }

    if (type && job.type !== type) {
      return false;
    }

    if (workMode && (job.workMode || '').toLowerCase() !== workMode) {
      return false;
    }

    if (source && (job.source || '').toLowerCase() !== source) {
      return false;
    }

    if (cutoff) {
      if (!job.postedAt) return false;
      const postedTime = new Date(job.postedAt).getTime();
      if (!Number.isFinite(postedTime) || postedTime < cutoff) return false;
    }

    return true;
  });

  const sort = cleanString(query.sort, 20) || 'newest';
  filtered.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title);
    if (sort === 'company') return a.company.localeCompare(b.company);

    const aTime = a.postedAt ? new Date(a.postedAt).getTime() : null;
    const bTime = b.postedAt ? new Date(b.postedAt).getTime() : null;

    if (sort === 'oldest') {
      if (aTime === null && bTime === null) return 0;
      if (aTime === null) return 1;
      if (bTime === null) return -1;
      return aTime - bTime;
    }

    // newest (default)
    if (aTime === null && bTime === null) return 0;
    if (aTime === null) return 1;
    if (bTime === null) return -1;
    return bTime - aTime;
  });

  return filtered;
}

// GET /api/jobs
router.get('/', async (req, res, next) => {
  try {
    const age = Date.now() - cache.fetchedAt;
    const wantsRefresh = req.query.refresh === '1' && age > REFRESH_COOLDOWN_MS;
    const needsFetch = cache.jobs.length === 0 || age > CACHE_TTL_MS || wantsRefresh;

    let stale = false;
    let warning = '';

    if (needsFetch) {
      const result = await refreshJobsCache();
      stale = result.stale;
      warning = result.warning;
    } else {
      const failedNames = cache.sources.filter((s) => !s.ok).map((s) => s.name);
      if (failedNames.length) {
        warning = `${failedNames.join(' and ')} could not be reached right now. Showing available listings.`;
      }
    }

    const facets = buildFacets(cache.jobs);
    const matched = filterAndSortJobs(cache.jobs, req.query);

    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const page = total > 0 ? Math.min(requestedPage, totalPages) : 1;
    const start = (page - 1) * limit;
    const jobs = matched.slice(start, start + limit);

    res.json({
      jobs,
      total,
      page,
      limit,
      totalPages,
      facets,
      sources: cache.sources,
      fetchedAt: cache.fetchedAt ? new Date(cache.fetchedAt).toISOString() : null,
      stale,
      warning
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/jobs/saved-searches
router.get('/saved-searches', auth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user).select('savedSearches');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }
    res.json({ savedSearches: user.savedSearches || [] });
  } catch (err) {
    next(err);
  }
});

// POST /api/jobs/saved-searches
router.post('/saved-searches', auth, async (req, res, next) => {
  try {
    const name = cleanString(req.body?.name, 60);
    if (name.length < 2) {
      return res.status(400).json({ message: 'Enter a search name (at least 2 characters).' });
    }

    const raw = req.body?.filters || {};
    const filters = {
      q: cleanString(raw.q, 120),
      location: cleanString(raw.location, 100),
      category: cleanString(raw.category, 80),
      type: normalizeType(cleanString(raw.type, 40)),
      workMode: cleanString(raw.workMode, 30).toLowerCase(),
      source: cleanString(raw.source, 40),
      datePosted: DATE_WINDOWS_MS[raw.datePosted] ? raw.datePosted : ''
    };

    const hasAnyFilter = Object.values(filters).some(Boolean);
    if (!hasAnyFilter) {
      return res.status(400).json({ message: 'Apply at least one filter before saving a search.' });
    }

    const user = await User.findById(req.user).select('savedSearches');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if ((user.savedSearches || []).length >= 15) {
      return res.status(400).json({ message: 'You can save up to 15 searches. Delete one first.' });
    }

    const exists = user.savedSearches.some((s) => s.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      return res.status(409).json({ message: 'You already have a saved search with this name.' });
    }

    user.savedSearches.push({ name, filters });
    await user.save();

    const created = user.savedSearches[user.savedSearches.length - 1];
    res.status(201).json({
      savedSearch: created,
      savedSearches: user.savedSearches
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/jobs/saved-searches/:id
router.delete('/saved-searches/:id', auth, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid saved search ID.' });
    }

    const user = await User.findOneAndUpdate(
      { _id: req.user, 'savedSearches._id': id },
      { $pull: { savedSearches: { _id: id } } },
      { new: true }
    ).select('savedSearches');

    if (!user) {
      return res.status(404).json({ message: 'Saved search not found.' });
    }

    res.json({ savedSearches: user.savedSearches || [] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
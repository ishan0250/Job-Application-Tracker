const express = require('express');
const mongoose = require('mongoose');
const Application = require('../models/Application');
const auth = require('../middleware/auth');

const router = express.Router();
const authMiddleware =
  typeof auth === 'function' ? auth : auth.requireAuth || auth.protect || auth.auth;

if (typeof authMiddleware === 'function') {
  router.use(authMiddleware);
}

const { STATUSES, PRIORITIES, WORK_MODES, JOB_TYPES, normalizeUrl } = Application;
const PRIORITY_RANK = { High: 3, Medium: 2, Low: 1 };
const MAX_ACTIVITY_ITEMS = 100;

function getUserId(req) {
  if (typeof req.user === 'string') return req.user;
  return req.user?._id || req.user?.id || req.userId;
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidHttpUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseOptionalDate(value) {
  if (value === undefined) return { provided: false, value: undefined };
  if (value === null || String(value).trim() === '') return { provided: true, value: null };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { provided: true, invalid: true };
  }
  return { provided: true, value: date };
}

function sanitizeTags(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : [];
  const seen = new Set();
  const result = [];
  for (const item of arr) {
    const clean = String(item || '').trim().slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 15) break;
  }
  return result;
}

function pushActivity(doc, entry) {
  doc.activity.push({
    type: entry.type || 'note',
    text: String(entry.text || '').trim().slice(0, 500),
    fromStatus: entry.fromStatus || '',
    toStatus: entry.toStatus || '',
    createdAt: new Date()
  });
  if (doc.activity.length > MAX_ACTIVITY_ITEMS) {
    doc.activity = doc.activity.slice(-MAX_ACTIVITY_ITEMS);
  }
}

// GET /api/applications - returns an array (compatible with Find Jobs & Overview)
router.get('/', async (req, res) => {
  try {
    const userId = getUserId(req);
    const filter = { userId };

    const { status, priority, source, q, sort } = req.query;

    if (status && STATUSES.includes(String(status))) {
      filter.status = String(status);
    }
    if (priority && PRIORITIES.includes(String(priority))) {
      filter.priority = String(priority);
    }
    if (source && String(source).trim()) {
      filter.source = new RegExp(`^${escapeRegex(String(source).trim())}$`, 'i');
    }
    if (q && String(q).trim()) {
      const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
      filter.$or = [
        { title: rx },
        { company: rx },
        { location: rx },
        { notes: rx },
        { tags: rx }
      ];
    }

    let sortObj = { updatedAt: -1 };
    switch (sort) {
      case 'newest':
        sortObj = { createdAt: -1 };
        break;
      case 'oldest':
        sortObj = { createdAt: 1 };
        break;
      case 'company':
        sortObj = { company: 1, title: 1 };
        break;
      case 'title':
        sortObj = { title: 1, company: 1 };
        break;
      case 'followup':
        sortObj = { followUpDate: 1, updatedAt: -1 };
        break;
      default:
        sortObj = { updatedAt: -1 };
    }

    const docs = await Application.find(filter).sort(sortObj).lean();

    if (sort === 'priority') {
      docs.sort(
        (a, b) =>
          (PRIORITY_RANK[b.priority] || 0) - (PRIORITY_RANK[a.priority] || 0) ||
          new Date(b.updatedAt) - new Date(a.updatedAt)
      );
    }

    return res.json(docs);
  } catch (err) {
    console.error('GET /api/applications error:', err);
    return res.status(500).json({ message: 'Failed to load applications.' });
  }
});

// GET /api/applications/summary
router.get('/summary', async (req, res) => {
  try {
    const userId = getUserId(req);
    const docs = await Application.find({ userId }).lean();

    const counts = {
      Wishlist: 0,
      Applied: 0,
      Interview: 0,
      Offer: 0,
      Rejected: 0
    };

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    let overdueCount = 0;
    const upcomingFollowUps = [];

    for (const doc of docs) {
      if (counts[doc.status] !== undefined) counts[doc.status] += 1;
      if (doc.followUpDate && doc.status !== 'Rejected' && doc.status !== 'Offer') {
        const dt = new Date(doc.followUpDate);
        if (dt < startOfToday) overdueCount += 1;
        upcomingFollowUps.push({
          _id: doc._id,
          title: doc.title,
          company: doc.company,
          status: doc.status,
          followUpDate: doc.followUpDate
        });
      }
    }

    upcomingFollowUps.sort((a, b) => new Date(a.followUpDate) - new Date(b.followUpDate));

    return res.json({
      total: docs.length,
      counts,
      overdueCount,
      upcomingFollowUps: upcomingFollowUps.slice(0, 5)
    });
  } catch (err) {
    console.error('GET /api/applications/summary error:', err);
    return res.status(500).json({ message: 'Failed to load summary.' });
  }
});

// GET /api/applications/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const doc = await Application.findOne({ _id: id, userId: getUserId(req) });
    if (!doc) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    return res.json(doc);
  } catch (err) {
    console.error('GET /api/applications/:id error:', err);
    return res.status(500).json({ message: 'Failed to load application.' });
  }
});

// POST /api/applications
router.post('/', async (req, res) => {
  try {
    const userId = getUserId(req);
    const title = String(req.body.title || '').trim();
    const company = String(req.body.company || '').trim();

    if (!title) return res.status(400).json({ message: 'Job title is required.' });
    if (!company) return res.status(400).json({ message: 'Company name is required.' });

    const status = req.body.status ? String(req.body.status) : 'Wishlist';
    if (!STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid application status.' });
    }

    const priority = req.body.priority ? String(req.body.priority) : 'Medium';
    if (!PRIORITIES.includes(priority)) {
      return res.status(400).json({ message: 'Invalid priority value.' });
    }

    const workMode = req.body.workMode ? String(req.body.workMode).toLowerCase() : '';
    if (!WORK_MODES.includes(workMode)) {
      return res.status(400).json({ message: 'Invalid work mode.' });
    }

    const jobType = req.body.jobType ? String(req.body.jobType).toLowerCase() : '';
    if (!JOB_TYPES.includes(jobType)) {
      return res.status(400).json({ message: 'Invalid job type.' });
    }

    const url = String(req.body.url || '').trim();
    if (url && !isValidHttpUrl(url)) {
      return res.status(400).json({ message: 'Job URL must start with http:// or https://.' });
    }

    const urlNormalized = normalizeUrl(url);
    if (urlNormalized) {
      const existing = await Application.findOne({ userId, urlNormalized }).lean();
      if (existing) {
        return res.status(409).json({
          message: `This job is already tracked under ${existing.status}.`
        });
      }
    }

    const appliedParsed = parseOptionalDate(req.body.appliedAt);
    if (appliedParsed.invalid) {
      return res.status(400).json({ message: 'Invalid applied date.' });
    }

    const followUpParsed = parseOptionalDate(req.body.followUpDate);
    if (followUpParsed.invalid) {
      return res.status(400).json({ message: 'Invalid follow-up date.' });
    }

    const appliedAt = appliedParsed.provided
      ? appliedParsed.value
      : status === 'Applied'
        ? new Date()
        : null;

    const contactEmail = String(req.body.contactEmail || '').trim().toLowerCase();
    if (contactEmail && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(contactEmail)) {
      return res.status(400).json({ message: 'Enter a valid contact email.' });
    }

    const doc = new Application({
      userId,
      title: title.slice(0, 140),
      company: company.slice(0, 120),
      location: String(req.body.location || '').trim().slice(0, 120),
      url: url.slice(0, 500),
      source: String(req.body.source || 'Manual').trim().slice(0, 60) || 'Manual',
      status,
      priority,
      workMode,
      jobType,
      salary: String(req.body.salary || '').trim().slice(0, 80),
      appliedAt,
      followUpDate: followUpParsed.provided ? followUpParsed.value : null,
      contactName: String(req.body.contactName || '').trim().slice(0, 100),
      contactEmail: contactEmail.slice(0, 150),
      tags: sanitizeTags(req.body.tags),
      notes: String(req.body.notes || '').trim().slice(0, 5000),
      activity: [
        {
          type: 'created',
          text: `Added to ${status}`,
          toStatus: status,
          createdAt: new Date()
        }
      ]
    });

    await doc.save();
    return res.status(201).json(doc);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'This job URL is already in your tracker.' });
    }
    if (err.name === 'ValidationError') {
      const msg = Object.values(err.errors)[0]?.message || 'Invalid application data.';
      return res.status(400).json({ message: msg });
    }
    console.error('POST /api/applications error:', err);
    return res.status(500).json({ message: 'Failed to create application.' });
  }
});

// PUT /api/applications/:id (supports full or partial updates)
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const userId = getUserId(req);
    const doc = await Application.findOne({ _id: id, userId });
    if (!doc) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    const has = (key) => Object.prototype.hasOwnProperty.call(req.body, key);
    const previousStatus = doc.status;

    if (has('title')) {
      const title = String(req.body.title || '').trim();
      if (!title) return res.status(400).json({ message: 'Job title is required.' });
      doc.title = title.slice(0, 140);
    }

    if (has('company')) {
      const company = String(req.body.company || '').trim();
      if (!company) return res.status(400).json({ message: 'Company name is required.' });
      doc.company = company.slice(0, 120);
    }

    if (has('location')) doc.location = String(req.body.location || '').trim().slice(0, 120);
    if (has('source')) doc.source = String(req.body.source || 'Manual').trim().slice(0, 60) || 'Manual';
    if (has('salary')) doc.salary = String(req.body.salary || '').trim().slice(0, 80);
    if (has('contactName')) doc.contactName = String(req.body.contactName || '').trim().slice(0, 100);
    if (has('notes')) doc.notes = String(req.body.notes || '').trim().slice(0, 5000);
    if (has('tags')) doc.tags = sanitizeTags(req.body.tags);

    if (has('contactEmail')) {
      const email = String(req.body.contactEmail || '').trim().toLowerCase();
      if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) {
        return res.status(400).json({ message: 'Enter a valid contact email.' });
      }
      doc.contactEmail = email.slice(0, 150);
    }

    if (has('url')) {
      const url = String(req.body.url || '').trim();
      if (url && !isValidHttpUrl(url)) {
        return res.status(400).json({ message: 'Job URL must start with http:// or https://.' });
      }
      const normalized = normalizeUrl(url);
      if (normalized && normalized !== doc.urlNormalized) {
        const dup = await Application.findOne({
          userId,
          urlNormalized: normalized,
          _id: { $ne: doc._id }
        }).lean();
        if (dup) {
          return res.status(409).json({
            message: `Another tracked job already uses this URL (${dup.status}).`
          });
        }
      }
      doc.url = url.slice(0, 500);
    }

    if (has('status')) {
      const status = String(req.body.status || '');
      if (!STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid application status.' });
      }
      doc.status = status;
    }

    if (has('priority')) {
      const priority = String(req.body.priority || '');
      if (!PRIORITIES.includes(priority)) {
        return res.status(400).json({ message: 'Invalid priority value.' });
      }
      doc.priority = priority;
    }

    if (has('workMode')) {
      const workMode = String(req.body.workMode || '').toLowerCase();
      if (!WORK_MODES.includes(workMode)) {
        return res.status(400).json({ message: 'Invalid work mode.' });
      }
      doc.workMode = workMode;
    }

    if (has('jobType')) {
      const jobType = String(req.body.jobType || '').toLowerCase();
      if (!JOB_TYPES.includes(jobType)) {
        return res.status(400).json({ message: 'Invalid job type.' });
      }
      doc.jobType = jobType;
    }

    if (has('appliedAt')) {
      const parsed = parseOptionalDate(req.body.appliedAt);
      if (parsed.invalid) return res.status(400).json({ message: 'Invalid applied date.' });
      doc.appliedAt = parsed.value;
    }

    if (has('followUpDate')) {
      const parsed = parseOptionalDate(req.body.followUpDate);
      if (parsed.invalid) return res.status(400).json({ message: 'Invalid follow-up date.' });
      doc.followUpDate = parsed.value;
    }

    if (doc.status !== previousStatus) {
      if (doc.status === 'Applied' && !doc.appliedAt) {
        doc.appliedAt = new Date();
      }
      pushActivity(doc, {
        type: 'status',
        text: `Moved from ${previousStatus} to ${doc.status}`,
        fromStatus: previousStatus,
        toStatus: doc.status
      });
    }

    await doc.save();
    return res.json(doc);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Another tracked job already uses this URL.' });
    }
    if (err.name === 'ValidationError') {
      const msg = Object.values(err.errors)[0]?.message || 'Invalid application data.';
      return res.status(400).json({ message: msg });
    }
    console.error('PUT /api/applications/:id error:', err);
    return res.status(500).json({ message: 'Failed to update application.' });
  }
});

// PATCH /api/applications/:id/status - fast status update for Kanban & table dropdowns
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const status = String(req.body.status || '');
    if (!STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid application status.' });
    }

    const doc = await Application.findOne({ _id: id, userId: getUserId(req) });
    if (!doc) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    const previousStatus = doc.status;
    if (previousStatus !== status) {
      doc.status = status;
      if (status === 'Applied' && !doc.appliedAt) {
        doc.appliedAt = new Date();
      }
      pushActivity(doc, {
        type: 'status',
        text: `Moved from ${previousStatus} to ${status}`,
        fromStatus: previousStatus,
        toStatus: status
      });
      await doc.save();
    }

    return res.json(doc);
  } catch (err) {
    console.error('PATCH /api/applications/:id/status error:', err);
    return res.status(500).json({ message: 'Failed to update status.' });
  }
});

// POST /api/applications/:id/activity - append timeline update/note
router.post('/:id/activity', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ message: 'Update note cannot be empty.' });
    }

    const doc = await Application.findOne({ _id: id, userId: getUserId(req) });
    if (!doc) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    pushActivity(doc, { type: 'note', text });
    await doc.save();

    return res.status(201).json(doc);
  } catch (err) {
    console.error('POST /api/applications/:id/activity error:', err);
    return res.status(500).json({ message: 'Failed to add activity update.' });
  }
});

// DELETE /api/applications/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid application ID.' });
    }

    const deleted = await Application.findOneAndDelete({ _id: id, userId: getUserId(req) });
    if (!deleted) {
      return res.status(404).json({ message: 'Application not found.' });
    }

    return res.json({ message: 'Application deleted.', id: deleted._id });
  } catch (err) {
    console.error('DELETE /api/applications/:id error:', err);
    return res.status(500).json({ message: 'Failed to delete application.' });
  }
});

module.exports = router;
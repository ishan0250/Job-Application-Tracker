const express = require('express');
const Application = require('../models/Application');
const auth = require('../middleware/auth');

const router = express.Router();

// Get all saved applications for the logged in user
router.get('/', auth, async (req, res) => {
  try {
    const apps = await Application.find({ user: req.user }).sort({ createdAt: -1 });
    res.json(apps);
  } catch (err) {
    res.status(500).json({ message: 'Error fetching applications' });
  }
});

// Add a new application
router.post('/', auth, async (req, res) => {
  try {
    const { jobTitle, company, location, jobType, applyUrl, source, status, notes } = req.body;

    if (!jobTitle || !company) {
      return res.status(400).json({ message: 'Job title and company are required' });
    }

    const newApp = new Application({
      user: req.user,
      jobTitle,
      company,
      location,
      jobType,
      applyUrl,
      source,
      status: status || 'Applied',
      notes: notes || ''
    });

    const saved = await newApp.save();
    res.status(201).json(saved);
  } catch (err) {
    res.status(500).json({ message: 'Error saving application' });
  }
});

// Update status or notes
router.put('/:id', auth, async (req, res) => {
  try {
    const { status, notes } = req.body;

    const app = await Application.findOne({ _id: req.params.id, user: req.user });
    if (!app) {
      return res.status(404).json({ message: 'Application not found' });
    }

    if (status) app.status = status;
    if (notes !== undefined) app.notes = notes;

    const updated = await app.save();
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: 'Error updating application' });
  }
});

// Delete an application
router.delete('/:id', auth, async (req, res) => {
  try {
    const deleted = await Application.findOneAndDelete({ _id: req.params.id, user: req.user });
    if (!deleted) {
      return res.status(404).json({ message: 'Application not found' });
    }
    res.json({ message: 'Deleted successfully' });
  } catch (err) {
    res.status(500).json({ message: 'Error deleting application' });
  }
});

module.exports = router;
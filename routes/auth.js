const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const auth = require('../middleware/auth');
const { isValidEmail, cleanString } = require('../utils/validate');

const router = express.Router();

function formatUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    skills: Array.isArray(user.skills) ? user.skills : [],
    preferredRoles: Array.isArray(user.preferredRoles) ? user.preferredRoles : [],
    preferredLocations: Array.isArray(user.preferredLocations) ? user.preferredLocations : [],
    theme: user.theme === 'dark' ? 'dark' : 'light',
    savedSearches: Array.isArray(user.savedSearches) ? user.savedSearches : [],
    createdAt: user.createdAt
  };
}

function signToken(userId) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    const err = new Error('Server authentication configuration is missing.');
    err.statusCode = 500;
    throw err;
  }
  return jwt.sign({ userId: String(userId) }, secret, { expiresIn: '7d' });
}

// POST /api/auth/register
router.post('/register', async (req, res, next) => {
  try {
    const name = cleanString(req.body?.name, 80);
    const email = cleanString(req.body?.email, 254).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      return res.status(400).json({ message: 'Full name must be at least 2 characters.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }
    if (password.length > 128) {
      return res.status(400).json({ message: 'Password cannot exceed 128 characters.' });
    }

    const existing = await User.findOne({ email }).select('_id');
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email,
      password: hashedPassword
    });

    const token = signToken(user._id);
    return res.status(201).json({
      token,
      name: user.name,
      user: formatUser(user)
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const email = cleanString(req.body?.email, 254).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ message: 'Please enter a valid email and password.' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid email or password.' });
    }

    const token = signToken(user._id);
    return res.json({
      token,
      name: user.name,
      user: formatUser(user)
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/auth/me
router.get('/me', auth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user).select('-password');
    if (!user) {
      return res.status(401).json({
        message: 'Account no longer exists. Please sign in again.',
        code: 'TOKEN_EXPIRED'
      });
    }
    return res.json({ user: formatUser(user) });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/auth/theme
router.patch('/theme', auth, async (req, res, next) => {
  try {
    const theme = req.body?.theme;
    if (theme !== 'light' && theme !== 'dark') {
      return res.status(400).json({ message: 'Theme must be "light" or "dark".' });
    }

    const user = await User.findByIdAndUpdate(
      req.user,
      { $set: { theme } },
      { new: true, runValidators: true }
    ).select('theme');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.json({ theme: user.theme });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
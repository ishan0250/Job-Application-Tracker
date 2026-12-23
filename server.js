const dns = require('dns');
const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

// Fixes local DNS ECONNREFUSED errors with MongoDB Atlas SRV records
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (_) {
  // Ignore if runtime restricts overriding DNS servers
}

const connectDB = require('./config/db');
const { apiNotFound, errorHandler } = require('./middleware/errorHandler');

const app = express();
app.disable('x-powered-by');

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Redirect legacy multi-page routes to the SPA hash routes
app.get('/auth.html', (req, res) => res.redirect('/#/login'));
app.get('/dashboard.html', (req, res) => res.redirect('/#/home'));

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// Ensure MongoDB is connected before handling API requests (serverless safe)
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    return next();
  } catch (err) {
    console.error('DB connection error:', err?.message || err);
    return res.status(503).json({
      message: 'Database is temporarily unavailable. Please try again.',
      code: 'DB_UNAVAILABLE'
    });
  }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/applications', require('./routes/applications'));

// Unknown API routes return JSON 404
app.use('/api', apiNotFound);

// SPA fallback for client routes without a file extension
app.use((req, res, next) => {
  if (req.method === 'GET' && !path.extname(req.path)) {
    return res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
  return res.status(404).send('Not found');
});

// Central JSON error handler
app.use(errorHandler);

if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  connectDB()
    .then(() => console.log('MongoDB connected'))
    .catch((err) => console.error('DB connection error:', err?.message || err));
  app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
}

module.exports = app;
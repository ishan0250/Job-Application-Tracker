function apiNotFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON body.' });
  }
  if (err.name === 'ValidationError') {
    const firstMsg = Object.values(err.errors)[0]?.message || 'Invalid input.';
    return res.status(400).json({ message: firstMsg });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ message: 'Invalid ID.' });
  }
  if (err.code === 11000) {
    return res.status(409).json({ message: 'This record already exists.' });
  }

  const status = err.statusCode || err.status || 500;
  if (status >= 500) {
    console.error(err);
  }

  res.status(status).json({
    message: status >= 500 ? 'Server error. Please try again.' : err.message
  });
}

module.exports = { apiNotFound, errorHandler };
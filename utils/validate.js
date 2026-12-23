const mongoose = require('mongoose');

function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isValidHttpUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id) && String(id).length === 24;
}

function cleanString(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanStringArray(arr, { maxItems = 30, maxLength = 60 } = {}) {
  if (!Array.isArray(arr)) return [];
  const cleaned = arr.map((item) => cleanString(item, maxLength)).filter(Boolean);
  return [...new Set(cleaned)].slice(0, maxItems);
}

module.exports = {
  isValidEmail,
  isValidHttpUrl,
  isValidObjectId,
  cleanString,
  cleanStringArray
};
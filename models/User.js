const mongoose = require('mongoose');

const savedSearchSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    filters: {
      q: { type: String, default: '' },
      location: { type: String, default: '' },
      category: { type: String, default: '' },
      type: { type: String, default: '' },
      workMode: { type: String, default: '' },
      source: { type: String, default: '' },
      datePosted: { type: String, default: '' }
    },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters.'],
      maxlength: [80, 'Name cannot exceed 80 characters.']
    },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254
    },
    password: {
      type: String,
      required: [true, 'Password is required.'],
      minlength: 6
    },
    skills: {
      type: [String],
      default: []
    },
    preferredRoles: {
      type: [String],
      default: []
    },
    preferredLocations: {
      type: [String],
      default: []
    },
    theme: {
      type: String,
      enum: ['light', 'dark'],
      default: 'light'
    },
    savedSearches: {
      type: [savedSearchSchema],
      default: []
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
const mongoose = require('mongoose');

const STATUSES = ['Wishlist', 'Applied', 'Interview', 'Offer', 'Rejected'];
const PRIORITIES = ['Low', 'Medium', 'High'];
const WORK_MODES = ['', 'remote', 'hybrid', 'onsite'];
const JOB_TYPES = ['', 'full-time', 'part-time', 'contract', 'internship', 'freelance'];

function normalizeUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/\/+$/, '');
}

const activitySchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['created', 'status', 'note', 'updated'],
      default: 'note'
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500
    },
    fromStatus: {
      type: String,
      default: ''
    },
    toStatus: {
      type: String,
      default: ''
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: true }
);

const applicationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: [true, 'Job title is required'],
      trim: true,
      maxlength: 140
    },
    company: {
      type: String,
      required: [true, 'Company name is required'],
      trim: true,
      maxlength: 120
    },
    location: {
      type: String,
      trim: true,
      maxlength: 120,
      default: ''
    },
    url: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    urlNormalized: {
      type: String,
      default: ''
    },
    source: {
      type: String,
      trim: true,
      maxlength: 60,
      default: 'Manual'
    },
    status: {
      type: String,
      enum: STATUSES,
      default: 'Wishlist',
      index: true
    },
    priority: {
      type: String,
      enum: PRIORITIES,
      default: 'Medium'
    },
    workMode: {
      type: String,
      enum: WORK_MODES,
      default: ''
    },
    jobType: {
      type: String,
      enum: JOB_TYPES,
      default: ''
    },
    salary: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    appliedAt: {
      type: Date,
      default: null
    },
    followUpDate: {
      type: Date,
      default: null
    },
    contactName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: ''
    },
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 150,
      default: ''
    },
    tags: {
      type: [String],
      default: []
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: ''
    },
    activity: {
      type: [activitySchema],
      default: []
    }
  },
  {
    timestamps: true
  }
);

applicationSchema.pre('validate', function () {
  this.urlNormalized = normalizeUrl(this.url);
});

// Prevent duplicate job URLs per user while allowing multiple manual entries with no URL
applicationSchema.index(
  { userId: 1, urlNormalized: 1 },
  {
    unique: true,
    partialFilterExpression: { urlNormalized: { $type: 'string', $gt: '' } }
  }
);

applicationSchema.index({ userId: 1, status: 1, updatedAt: -1 });

const Application = mongoose.model('Application', applicationSchema);
Application.STATUSES = STATUSES;
Application.PRIORITIES = PRIORITIES;
Application.WORK_MODES = WORK_MODES;
Application.JOB_TYPES = JOB_TYPES;
Application.normalizeUrl = normalizeUrl;

module.exports = Application;
const mongoose = require('mongoose');

let connecting = null;

async function connectDB() {
  if (mongoose.connection.readyState === 1) return;

  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is missing in .env');
  }

  // avoid duplicate connects if two requests hit on startup
  if (!connecting) {
    connecting = mongoose.connect(process.env.MONGO_URI).finally(() => {
      connecting = null;
    });
  }

  await connecting;
}

module.exports = connectDB;
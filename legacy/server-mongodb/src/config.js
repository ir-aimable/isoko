require('dotenv').config();

const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'mongodb://127.0.0.1:27017/mpos?replicaSet=rs0',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  timezone: process.env.REPORT_TIMEZONE || 'Africa/Kigali',
  dnsServers: (process.env.DNS_SERVERS || '').split(',').map((s) => s.trim()).filter(Boolean),
  // Login/register attempts per IP per 15 minutes (recovery is 1/2 of this per hour). Only raise for tests.
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT || 10),
};

if (!config.jwtSecret) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
  config.jwtSecret = 'dev-only-secret-do-not-use-in-production';
  console.warn('[config] JWT_SECRET not set, using an insecure development secret');
}

module.exports = config;

require('dotenv').config({ quiet: true });

const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/isoko_pos',
  // Hosted Postgres (Render, Neon, Supabase…) needs TLS. Set DATABASE_SSL=false for a local server.
  databaseSsl: (process.env.DATABASE_SSL ?? (process.env.NODE_ENV === 'production' ? 'true' : 'false')) === 'true',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  timezone: process.env.REPORT_TIMEZONE || 'Africa/Kigali',
  // Login/register attempts per IP per 15 minutes. Only raise this for tests.
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT || 10),
};

if (!config.jwtSecret) {
  if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET must be set in production');
  config.jwtSecret = 'dev-only-secret-do-not-use-in-production';
  if (process.env.NODE_ENV !== 'test') console.warn('[config] JWT_SECRET not set, using an insecure development secret');
}

module.exports = config;

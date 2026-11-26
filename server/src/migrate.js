const fs = require('node:fs');
const path = require('node:path');
const { connect, withTransaction, close } = require('./db');

const DIR = path.join(__dirname, '..', 'db', 'migrations');

/** Applies every db/migrations/*.sql file not applied yet, in name order. Safe to run repeatedly. */
async function migrate({ quiet = false } = {}) {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
  const applied = await withTransaction(async (c) => {
    // Two server instances starting together must not both migrate.
    await c.query('SELECT pg_advisory_xact_lock(7426001)');
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await c.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
    const ran = [];
    for (const file of files) {
      if (done.has(file)) continue;
      await c.query(fs.readFileSync(path.join(DIR, file), 'utf8'));
      await c.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      ran.push(file);
    }
    return ran;
  });
  if (!quiet) console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Database schema is up to date.');
  return applied;
}

if (require.main === module) {
  connect();
  migrate()
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exitCode = 1;
    })
    .finally(close);
}

module.exports = { migrate };

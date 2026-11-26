const { Pool, types } = require('pg');
const config = require('./config');

// BIGINT (money, counts, revisions) as JS numbers. RWF amounts stay far below 2^53.
types.setTypeParser(types.builtins.INT8, (v) => Number(v));
// SUM() over BIGINT returns NUMERIC; the schema stores no fractional money, so it is a whole number too.
types.setTypeParser(types.builtins.NUMERIC, (v) => Number(v));

let pool = null;

function connect(url = config.databaseUrl) {
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      ssl: config.databaseSsl ? { rejectUnauthorized: false } : false,
      max: 10,
    });
    pool.on('error', (err) => console.error('[db] idle client error', err.message));
  }
  return pool;
}

function getPool() {
  if (!pool) throw new Error('Database not connected. Call connect() first.');
  return pool;
}

const query = (text, params) => getPool().query(text, params);

/** Runs fn(client) inside BEGIN/COMMIT; rolls back on any error. */
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function close() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = { connect, getPool, query, withTransaction, close };

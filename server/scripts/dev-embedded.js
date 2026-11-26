// Runs the API on a throwaway embedded PostgreSQL: no database install needed.
// For trying the app locally and for the mobile end-to-end tests.
//
//   npm run dev:embedded               # data kept in .pgdata/ between runs
//   npm run dev:embedded -- --fresh    # start from an empty database
//
// PORT (default 4000) picks the API port.
const fs = require('node:fs');
const path = require('node:path');
const EmbeddedPostgres = require('embedded-postgres').default;

const fresh = process.argv.includes('--fresh');
const dataDir = path.join(__dirname, '..', '.pgdata');
const pgPort = Number(process.env.PG_PORT || 54329);

async function main() {
  if (fresh) fs.rmSync(dataDir, { recursive: true, force: true });
  const isNew = !fs.existsSync(path.join(dataDir, 'PG_VERSION'));
  const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'postgres', port: pgPort, persistent: true, onLog: () => {} });
  if (isNew) await pg.initialise();
  await pg.start();
  if (isNew) await pg.createDatabase('isoko_pos');

  process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${pgPort}/isoko_pos`;
  process.env.DATABASE_SSL = 'false';
  process.env.AUTH_RATE_LIMIT = process.env.AUTH_RATE_LIMIT || '1000';
  const server = await require('../src/index').start();
  const stop = () => server.close(async () => {
    await require('../src/db').close();
    await pg.stop();
    process.exit(0);
  });
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

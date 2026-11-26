const config = require('./config');
const { createApp } = require('./app');
const { connect, close } = require('./db');
const { migrate } = require('./migrate');

/** Connects, applies migrations and starts listening. Resolves with the HTTP server. */
async function start() {
  connect();
  await migrate();
  return new Promise((resolve) => {
    const server = createApp().listen(config.port, () => {
      console.log(`Isoko POS API listening on http://localhost:${config.port} (docs: /api/docs)`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  start()
    .then((server) => {
      const shutdown = () => server.close(() => void close().finally(() => process.exit(0)));
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start server:', err.message);
      if (err.code === 'ECONNREFUSED') {
        console.error(
          `No PostgreSQL is reachable at ${config.databaseUrl.replace(/\/\/[^@]*@/, '//')}.\n` +
            '  • To try the API without installing PostgreSQL:  npm run dev:embedded\n' +
            '  • Or start PostgreSQL / set DATABASE_URL in server/.env (see .env.example).',
        );
      }
      process.exit(1);
    });
}

module.exports = { start };

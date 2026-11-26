const config = require('./config');
const { createApp } = require('./app');
const { connect, close } = require('./db');
const { migrate } = require('./migrate');

async function start() {
  await connect();
  await migrate();
  const server = createApp().listen(config.port, () => {
    console.log(`MPOS API listening on http://localhost:${config.port}`);
  });

  const shutdown = () => {
    server.close(() => void close().finally(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});

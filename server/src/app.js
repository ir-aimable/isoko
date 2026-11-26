const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const { query } = require('./db');
const { buildOpenApiSpec } = require('./openapi');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ status: 'ok', database: 'up', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'down', time: new Date().toISOString() });
    }
  });
  app.use('/api/auth', require('./routes/authRoutes'));
  app.use('/api/sync', require('./routes/syncRoutes'));
  app.use('/api/reports', require('./routes/reportRoutes'));

  const spec = buildOpenApiSpec();
  app.get('/api/openapi.json', (_req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec, {
    customSiteTitle: 'Isoko POS API',
    swaggerOptions: { persistAuthorization: true, docExpansion: 'list' },
  }));

  app.use((_req, res) => res.status(404).json({ code: 'NOT_FOUND', error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ code: 'VALIDATION', error: 'Body is not valid JSON' });
    console.error(err);
    return res.status(500).json({ code: 'SERVER_ERROR', error: 'Internal server error' });
  });
  return app;
}

module.exports = { createApp };

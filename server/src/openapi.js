// OpenAPI 3 description of the API, served at /api/openapi.json and as Swagger UI at /api/docs.
// test/api.test.js fails if a route exists that is not described here (or the other way round).

const err = { $ref: '#/components/schemas/Error' };
const json = (schema) => ({ 'application/json': { schema } });
const ok = (description, schema) => ({ description, content: json(schema) });
const errors = (...codes) =>
  Object.fromEntries(codes.map((c) => [c, ok({ 400: 'Invalid input', 401: 'Not signed in / wrong credentials', 403: 'Admin only', 409: 'Conflict', 429: 'Rate limited' }[c], err)]));

function buildOpenApiSpec() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Isoko POS API',
      version: '2.0.0',
      description:
        'Cloud synchronisation service for the Isoko POS mobile app (point of sale and credit book for Kigali City Market traders).\n\n' +
        'The phone works offline against its own SQLite database and exchanges changes with this API. ' +
        'Money is in whole RWF. Customer balances and stock levels are derived, never stored. ' +
        'A credit sale that would take a customer over their limit is refused by PostgreSQL itself (code `CREDIT_LIMIT_EXCEEDED`).\n\n' +
        'To try protected endpoints: call `POST /api/auth/login`, click **Authorize** and paste the `token`.',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        Error: { type: 'object', properties: { code: { type: 'string' }, error: { type: 'string' } } },
        Session: {
          type: 'object',
          properties: { token: { type: 'string' }, shop: { type: 'object' }, user: { type: 'object' } },
        },
        Change: {
          type: 'object',
          required: ['table', 'row'],
          properties: {
            table: { type: 'string', enum: ['shops', 'users', 'products', 'customers', 'stock_adjustments', 'sales', 'repayments'] },
            row: { type: 'object', description: 'Row in the table\'s sync shape. Sales carry `items: [{line_no, product_id, quantity, unit_price}]`.' },
          },
        },
      },
    },
    paths: {
      '/api/health': {
        get: { tags: ['System'], summary: 'Service and database health', responses: { 200: ok('Up', { type: 'object' }), 503: ok('Database down', { type: 'object' }) } },
      },
      '/api/auth/phone-check': {
        post: {
          tags: ['Auth'],
          summary: 'Is this shop phone number still free?',
          requestBody: { required: true, content: json({ type: 'object', properties: { phone: { type: 'string', example: '0788123456' } } }) },
          responses: { 200: ok('Answer', { type: 'object', properties: { available: { type: 'boolean' } } }), ...errors(400, 429) },
        },
      },
      '/api/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Register a shop and its owner (IDs are generated on the phone)',
          requestBody: {
            required: true,
            content: json({
              type: 'object',
              required: ['shop', 'owner', 'pin'],
              properties: {
                shop: { type: 'object', example: { id: '7d2c4c0e-5b7a-4b5e-9a39-0c1f7f1d0a11', shop_name: 'Mama Grace Groceries', phone: '0788123456', location: 'Block B, Stall 14' } },
                owner: { type: 'object', example: { id: '0b6c9f61-2f4e-4a0a-9a51-3cbe1e2f8b22', full_name: 'Grace Uwase' } },
                pin: { type: 'string', example: '2580' },
              },
            }),
          },
          responses: { 201: ok('Registered', { $ref: '#/components/schemas/Session' }), ...errors(400, 409, 429) },
        },
      },
      '/api/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Log in with the shop phone and a staff PIN',
          requestBody: { required: true, content: json({ type: 'object', properties: { phone: { type: 'string' }, pin: { type: 'string' }, userId: { type: 'string', format: 'uuid' } } }) },
          responses: { 200: ok('Signed in', { $ref: '#/components/schemas/Session' }), ...errors(400, 401, 429) },
        },
      },
      '/api/auth/recover': {
        post: {
          tags: ['Auth'],
          summary: 'Owner forgot the PIN: one-time recovery code sets a new one',
          requestBody: {
            required: true,
            content: json({ type: 'object', properties: { phone: { type: 'string' }, recoveryCode: { type: 'string' }, newPin: { type: 'string' }, newRecoveryHash: { type: 'string' } } }),
          },
          responses: { 200: ok('PIN reset', { $ref: '#/components/schemas/Session' }), ...errors(400, 401, 429) },
        },
      },
      '/api/sync/push': {
        post: {
          tags: ['Sync'],
          summary: 'Send queued changes from the phone',
          description: 'Each change is applied on its own. Refused changes are listed in `rejected` with a code (e.g. `CREDIT_LIMIT_EXCEEDED`, `FORBIDDEN`, `MISSING_PARENT`) and never block the others. Edits use last-write-wins on `updated_at`.',
          security: [{ bearer: [] }],
          requestBody: { required: true, content: json({ type: 'object', properties: { changes: { type: 'array', items: { $ref: '#/components/schemas/Change' } } } }) },
          responses: {
            200: ok('Outcome', { type: 'object', properties: { accepted: { type: 'array', items: { type: 'object' } }, rejected: { type: 'array', items: { type: 'object' } } } }),
            ...errors(400, 401),
          },
        },
      },
      '/api/sync/pull': {
        get: {
          tags: ['Sync'],
          summary: 'Fetch every change after a revision cursor',
          security: [{ bearer: [] }],
          parameters: [
            { name: 'since', in: 'query', schema: { type: 'integer', minimum: 0 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 2000 } },
          ],
          responses: {
            200: ok('Changes', { type: 'object', properties: { changes: { type: 'object' }, cursor: { type: 'integer' }, hasMore: { type: 'boolean' } } }),
            ...errors(400, 401),
          },
        },
      },
      '/api/reports/summary': {
        get: {
          tags: ['Reports'],
          summary: 'Sales totals by payment method, per day, repayments and top products',
          security: [{ bearer: [] }],
          parameters: [
            { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } },
            { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } },
          ],
          responses: { 200: ok('Summary', { type: 'object' }), ...errors(400, 401, 403) },
        },
      },
      '/api/reports/debtors': {
        get: {
          tags: ['Reports'],
          summary: 'Customers who owe money, largest debt first',
          security: [{ bearer: [] }],
          responses: { 200: ok('Debtors', { type: 'object' }), ...errors(401, 403) },
        },
      },
      '/api/reports/low-stock': {
        get: {
          tags: ['Reports'],
          summary: 'Products at or below the low-stock level',
          security: [{ bearer: [] }],
          responses: { 200: ok('Products', { type: 'object' }), ...errors(401, 403) },
        },
      },
    },
  };
}

module.exports = { buildOpenApiSpec };

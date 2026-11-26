// OpenAPI 3 description of every endpoint. Served at /api/docs (Swagger UI)
// and /api/openapi.json. test/docs.test.js fails if a route is added or removed
// without updating this file.

const uuid = { type: 'string', format: 'uuid', example: '3f2b8c1e-6d1a-4e2f-9b7c-1a2b3c4d5e6f' };
const isoDate = { type: 'string', format: 'date-time', example: '2026-11-08T09:30:00.000Z' };
const nullableDate = { ...isoDate, nullable: true, example: null };
const money = { type: 'number', example: 7500 };
const pin = { type: 'string', pattern: '^\\d{4}$', example: '4821', description: '4-digit PIN' };
const phone = {
  type: 'string',
  example: '0788123456',
  description: 'Any common spelling (0788123456, +250 78 812 3456, 788123456…). Stored as +250788123456.',
};
const bcryptHash = {
  type: 'string',
  pattern: '^\\$2[aby]\\$\\d{2}\\$[./A-Za-z0-9]{53}$',
  example: '$2a$08$abcdefghijklmnopqrstuuJ1rGvF0pQdX9yZbC2eD3fG4hI5jK6lm',
  description: 'bcrypt hash (never the plain value)',
};

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema, example) => ({ 'application/json': { schema, ...(example ? { example } : {}) } });
const errorResponse = (description, example) => ({ description, content: json(ref('Error'), { error: example }) });

// Fields every synced record has.
const syncFields = {
  updated_at: { ...isoDate, description: 'Device time of the last edit; newer wins (last-write-wins).' },
  deleted_at: { ...nullableDate, description: 'Soft delete. Set to delete the record on every device.' },
};
// Extra fields the server adds when sending records down.
const serverFields = {
  merchant_id: { ...uuid, readOnly: true },
  rev: { type: 'integer', readOnly: true, example: 42, description: 'Server revision number used as the pull cursor.' },
};

const schemas = {
  Error: {
    type: 'object',
    required: ['error'],
    properties: { error: { type: 'string', example: 'Wrong phone number or PIN' } },
  },
  Merchant: {
    type: 'object',
    description: 'The shop. One per account.',
    required: ['id', 'shop_name', 'owner_name', 'phone', 'tax_rate', 'low_stock_threshold', 'currency', 'updated_at'],
    properties: {
      id: uuid,
      shop_name: { type: 'string', example: 'Mama Grace Groceries' },
      owner_name: { type: 'string', example: 'Grace Uwase' },
      phone,
      location: { type: 'string', nullable: true, example: 'Block B, Stall 14' },
      tax_rate: { type: 'number', minimum: 0, maximum: 100, example: 0, description: 'Percent added on top of prices.' },
      low_stock_threshold: { type: 'integer', minimum: 0, example: 5 },
      currency: { type: 'string', example: 'RWF' },
      recovery_hash: { ...bcryptHash, nullable: true, description: 'Hash of the owner recovery code (FR-15).' },
      created_at: isoDate,
      updated_at: isoDate,
      rev: serverFields.rev,
    },
  },
  User: {
    type: 'object',
    description: 'Shop staff. Admins have full access; attendants record sales and repayments only.',
    required: ['id', 'name', 'role', 'pin_hash', 'updated_at'],
    properties: {
      id: uuid,
      name: { type: 'string', example: 'Eric Mugisha' },
      role: { type: 'string', enum: ['admin', 'attendant'] },
      pin_hash: bcryptHash,
      ...syncFields,
      ...serverFields,
    },
  },
  Product: {
    type: 'object',
    required: ['id', 'name', 'price', 'stock_qty', 'updated_at'],
    properties: {
      id: uuid,
      name: { type: 'string', example: 'Rice 5kg' },
      barcode: { type: 'string', nullable: true, example: '6001234567890' },
      price: { ...money, minimum: 0 },
      stock_qty: {
        type: 'integer',
        example: 10,
        description: 'Stock before this device\'s unsynced sales. The server subtracts each new sale line once.',
      },
      ...syncFields,
      ...serverFields,
    },
  },
  Customer: {
    type: 'object',
    description: 'Credit customer. Debt is never stored: opening_balance + credit sales − repayments.',
    required: ['id', 'name', 'credit_ceiling', 'opening_balance', 'updated_at'],
    properties: {
      id: uuid,
      name: { type: 'string', example: 'Jean Bosco' },
      phone: { type: 'string', nullable: true, example: '0788000000' },
      credit_ceiling: { ...money, minimum: 0, example: 50000, description: 'Credit limit (FR-07).' },
      opening_balance: { ...money, example: 0, description: 'Debt carried over from the paper ledger.' },
      ...syncFields,
      ...serverFields,
    },
  },
  Sale: {
    type: 'object',
    required: ['id', 'receipt_no', 'subtotal', 'tax', 'total', 'payment_method', 'created_at', 'updated_at'],
    properties: {
      id: uuid,
      user_id: { ...uuid, nullable: true, description: 'Who made the sale.' },
      customer_id: { ...uuid, nullable: true, description: 'Required for credit sales.' },
      receipt_no: { type: 'string', example: 'R261108-K7QH9' },
      subtotal: money,
      tax: { ...money, example: 0 },
      total: money,
      payment_method: { type: 'string', enum: ['cash', 'momo', 'credit'] },
      created_at: isoDate,
      ...syncFields,
      ...serverFields,
    },
  },
  SaleItem: {
    type: 'object',
    required: ['id', 'sale_id', 'product_name', 'unit_price', 'quantity', 'line_total', 'updated_at'],
    properties: {
      id: uuid,
      sale_id: uuid,
      product_id: { ...uuid, nullable: true },
      product_name: { type: 'string', example: 'Rice 5kg' },
      unit_price: money,
      quantity: { type: 'integer', minimum: 1, example: 2 },
      line_total: { ...money, example: 15000 },
      ...syncFields,
      ...serverFields,
    },
  },
  Repayment: {
    type: 'object',
    required: ['id', 'customer_id', 'amount', 'method', 'created_at', 'updated_at'],
    properties: {
      id: uuid,
      customer_id: uuid,
      user_id: { ...uuid, nullable: true },
      amount: { ...money, exclusiveMinimum: true, minimum: 0, example: 5000 },
      method: { type: 'string', enum: ['cash', 'momo'] },
      note: { type: 'string', nullable: true, maxLength: 500, example: 'Paid by son' },
      created_at: isoDate,
      ...syncFields,
      ...serverFields,
    },
  },
  AuthResponse: {
    type: 'object',
    required: ['token', 'merchantId', 'userId', 'role'],
    properties: {
      token: { type: 'string', description: 'JWT. Send as `Authorization: Bearer <token>`. Valid 7 days.' },
      merchantId: uuid,
      userId: uuid,
      role: { type: 'string', enum: ['admin', 'attendant'] },
    },
  },
  LoginResponse: {
    allOf: [
      ref('AuthResponse'),
      {
        type: 'object',
        properties: {
          user: {
            type: 'object',
            properties: { id: uuid, name: { type: 'string' }, role: { type: 'string', enum: ['admin', 'attendant'] } },
          },
          merchant: ref('Merchant'),
        },
      },
    ],
  },
  SyncChange: {
    type: 'object',
    required: ['table', 'row'],
    description:
      'One record to upload. `row` must match the schema of its table (Merchant, User, Product, Customer, Sale, SaleItem, Repayment).',
    properties: {
      table: { type: 'string', enum: ['merchants', 'users', 'products', 'customers', 'sales', 'sale_items', 'repayments'] },
      row: {
        oneOf: [ref('Merchant'), ref('User'), ref('Product'), ref('Customer'), ref('Sale'), ref('SaleItem'), ref('Repayment')],
      },
    },
  },
  PushResponse: {
    type: 'object',
    properties: {
      accepted: {
        type: 'array',
        description: 'Delivered. Includes rows skipped because the server copy was newer.',
        items: { type: 'object', properties: { table: { type: 'string' }, id: uuid } },
      },
      rejected: {
        type: 'array',
        description: 'Refused one by one (role rules or invalid data). Other rows still go through.',
        items: {
          type: 'object',
          properties: {
            table: { type: 'string' },
            id: uuid,
            reason: { type: 'string', example: 'Only the merchant admin can change this record' },
          },
        },
      },
    },
  },
  PullResponse: {
    type: 'object',
    properties: {
      changes: {
        type: 'object',
        description: 'Changed records grouped by table, oldest revision first.',
        properties: {
          merchants: { type: 'array', items: ref('Merchant') },
          users: { type: 'array', items: ref('User') },
          products: { type: 'array', items: ref('Product') },
          customers: { type: 'array', items: ref('Customer') },
          sales: { type: 'array', items: ref('Sale') },
          sale_items: { type: 'array', items: ref('SaleItem') },
          repayments: { type: 'array', items: ref('Repayment') },
        },
      },
      cursor: { type: 'integer', example: 128, description: 'Send as `since` on the next pull.' },
      hasMore: { type: 'boolean', description: 'Pull again straight away if true.' },
    },
  },
  SalesReport: {
    type: 'object',
    properties: {
      period: { type: 'string', enum: ['daily', 'monthly'] },
      from: isoDate,
      to: isoDate,
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            period: { ...isoDate, description: 'Start of the day or month (Africa/Kigali).' },
            sales_count: { type: 'integer', example: 12 },
            total: { ...money, example: 154000 },
            cash: { ...money, example: 90000 },
            momo: { ...money, example: 40000 },
            credit: { ...money, example: 24000 },
          },
        },
      },
    },
  },
  DebtorsReport: {
    type: 'object',
    properties: {
      totalOutstanding: { ...money, example: 25000 },
      customers: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: uuid,
            name: { type: 'string', example: 'Jean Bosco' },
            phone: { type: 'string', nullable: true },
            credit_ceiling: money,
            current_debt: { ...money, example: 25000 },
          },
        },
      },
    },
  },
};

const bearer = [{ bearerAuth: [] }];

const paths = {
  '/api/health': {
    get: {
      tags: ['System'],
      summary: 'Health check',
      description: 'Used by Render to check the service is up. Does not touch the database.',
      security: [],
      responses: {
        200: {
          description: 'Service is running',
          content: json(
            { type: 'object', properties: { status: { type: 'string', example: 'ok' }, time: isoDate } },
          ),
        },
      },
    },
  },

  '/api/auth/register': {
    post: {
      tags: ['Auth'],
      summary: 'Register a shop (FR-01)',
      description:
        'Creates the shop and its owner (admin) in the cloud. The phone sends the IDs it generated offline so records keep their identity. Rate limited: 10 requests per 15 minutes per IP (shared with login).',
      security: [],
      requestBody: {
        required: true,
        content: json(
          {
            type: 'object',
            required: ['merchant', 'user', 'pin'],
            properties: {
              merchant: {
                type: 'object',
                required: ['id', 'shop_name', 'owner_name', 'phone'],
                properties: {
                  id: uuid,
                  shop_name: { type: 'string', minLength: 2, maxLength: 120, example: 'Mama Grace Groceries' },
                  owner_name: { type: 'string', minLength: 2, maxLength: 120, example: 'Grace Uwase' },
                  phone,
                  location: { type: 'string', nullable: true, maxLength: 160 },
                  tax_rate: { type: 'number', minimum: 0, maximum: 100, default: 0 },
                  low_stock_threshold: { type: 'integer', minimum: 0, default: 5 },
                  currency: { type: 'string', default: 'RWF' },
                  recovery_hash: { ...bcryptHash, nullable: true },
                  created_at: isoDate,
                  updated_at: isoDate,
                },
              },
              user: {
                type: 'object',
                required: ['id', 'name'],
                properties: { id: uuid, name: { type: 'string', minLength: 2, maxLength: 120, example: 'Grace Uwase' } },
              },
              pin,
            },
          },
        ),
      },
      responses: {
        201: { description: 'Shop registered; you are logged in as the owner', content: json(ref('AuthResponse')) },
        400: errorResponse('Invalid data (e.g. PIN not 4 digits)', 'Invalid registration data'),
        409: {
          description:
            '`PHONE_TAKEN`: another shop uses this number (choose another). `ALREADY_REGISTERED`: this same shop was already registered (log in instead).',
          content: json(
            { allOf: [ref('Error'), { type: 'object', properties: { code: { type: 'string', enum: ['PHONE_TAKEN', 'ALREADY_REGISTERED'] } } }] },
            { code: 'PHONE_TAKEN', error: 'This phone number is already used by another shop. Each shop needs its own number.' },
          ),
        },
        429: errorResponse('Too many attempts', 'Too many attempts. Try again in 15 minutes.'),
      },
    },
  },

  '/api/auth/phone-check': {
    post: {
      tags: ['Auth'],
      summary: 'Check a phone number is free before registering',
      description:
        'Each shop needs its own phone number (it is the shop login). The app calls this while registering, when online. Rate limited: 30 requests per 15 minutes per IP.',
      security: [],
      requestBody: {
        required: true,
        content: json({ type: 'object', required: ['phone'], properties: { phone } }, { phone: '0788123456' }),
      },
      responses: {
        200: {
          description: 'Whether a new shop can use this number',
          content: json({ type: 'object', properties: { available: { type: 'boolean', example: false } } }),
        },
        400: errorResponse('Not a valid phone number', 'A valid phone number is required'),
        429: errorResponse('Too many checks', 'Too many checks. Try again later.'),
      },
    },
  },

  '/api/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Log in with the shop phone and a PIN (FR-02)',
      description:
        'Any staff member can log in with their own PIN. Also used to restore a shop onto a new phone. Pass `userId` to log in as a specific person. Rate limited: 10 requests per 15 minutes per IP.',
      security: [],
      requestBody: {
        required: true,
        content: json(
          {
            type: 'object',
            required: ['phone', 'pin'],
            properties: { phone, pin, userId: { ...uuid, description: 'Optional: which staff member.' } },
          },
          { phone: '0788123456', pin: '4821' },
        ),
      },
      responses: {
        200: { description: 'Logged in', content: json(ref('LoginResponse')) },
        400: errorResponse('Missing phone or PIN', 'Phone and 4-digit PIN are required'),
        401: errorResponse('Wrong phone or PIN (same message for both)', 'Wrong phone number or PIN'),
        429: errorResponse('Too many attempts', 'Too many attempts. Try again in 15 minutes.'),
      },
    },
  },

  '/api/auth/recover': {
    post: {
      tags: ['Auth'],
      summary: 'Forgot PIN: reset the owner PIN with the recovery code (FR-15)',
      description:
        'Checks the one-time recovery code, sets the new owner PIN and replaces the code with `newRecoveryHash`. All logins issued before the reset stop working. Rate limited: 5 requests per hour per IP.',
      security: [],
      requestBody: {
        required: true,
        content: json(
          {
            type: 'object',
            required: ['phone', 'recoveryCode', 'newPin', 'newRecoveryHash'],
            properties: {
              phone,
              recoveryCode: {
                type: 'string',
                pattern: '^[A-Z0-9]{12}$',
                example: 'K7QH9MXP2WRD',
                description: 'The code without dashes, upper case.',
              },
              newPin: pin,
              newRecoveryHash: { ...bcryptHash, description: 'Hash of the next recovery code, generated on the phone.' },
              userId: { ...uuid, description: 'Optional: which admin. Defaults to the shop owner.' },
            },
          },
        ),
      },
      responses: {
        200: { description: 'PIN reset; you are logged in as the owner', content: json(ref('LoginResponse')) },
        400: errorResponse('Missing or malformed fields', 'Phone, recovery code and a 4-digit PIN are required'),
        401: errorResponse(
          'Wrong phone, wrong code, or code already used (same message for all)',
          'Wrong phone number or recovery code',
        ),
        429: errorResponse('Too many attempts', 'Too many recovery attempts. Try again in an hour.'),
      },
    },
  },

  '/api/sync/push': {
    post: {
      tags: ['Sync'],
      summary: 'Upload changed records (FR-13)',
      description: [
        'Uploads records saved on the phone. Parents are applied before children; the whole batch is one transaction.',
        '',
        '- **Last-write-wins:** a row only replaces the cloud copy if its `updated_at` is newer.',
        '- **Attendants** may only create `sales`, `sale_items` and `repayments` for themselves; they cannot edit or delete.',
        '- **Stock:** each new `sale_items` row reduces the product stock once.',
        '- Invalid rows are rejected one by one; the rest still go through.',
      ].join('\n'),
      security: bearer,
      requestBody: {
        required: true,
        content: json(
          {
            type: 'object',
            required: ['changes'],
            properties: { changes: { type: 'array', maxItems: 1000, items: ref('SyncChange') } },
          },
          {
            changes: [
              {
                table: 'products',
                row: {
                  id: '3f2b8c1e-6d1a-4e2f-9b7c-1a2b3c4d5e6f',
                  name: 'Rice 5kg',
                  barcode: '6001234567890',
                  price: 7500,
                  stock_qty: 10,
                  updated_at: '2026-11-08T09:30:00.000Z',
                  deleted_at: null,
                },
              },
            ],
          },
        ),
      },
      responses: {
        200: { description: 'Processed', content: json(ref('PushResponse')) },
        400: errorResponse('Payload is not a list of changes', 'Invalid push payload'),
        401: errorResponse('Not logged in, token expired, PIN reset, or account removed', 'Invalid or expired token'),
      },
    },
  },

  '/api/sync/pull': {
    get: {
      tags: ['Sync'],
      summary: 'Download records changed since a cursor (FR-13)',
      description:
        'Returns every record of your shop with a revision greater than `since`, oldest first. Start with `since=0`; keep calling with the returned `cursor` while `hasMore` is true.',
      security: bearer,
      parameters: [
        { name: 'since', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 }, description: 'Last cursor you received.' },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 2000, default: 500 } },
      ],
      responses: {
        200: { description: 'Changes', content: json(ref('PullResponse')) },
        400: errorResponse('Bad since/limit', 'since and limit must be non-negative numbers'),
        401: errorResponse('Not logged in, token expired, PIN reset, or account removed', 'Invalid or expired token'),
      },
    },
  },

  '/api/reports/sales': {
    get: {
      tags: ['Reports'],
      summary: 'Sales totals per day or month (FR-14)',
      description: 'Totals split by payment method. Days and months follow Africa/Kigali time. Admin only.',
      security: bearer,
      parameters: [
        { name: 'period', in: 'query', schema: { type: 'string', enum: ['daily', 'monthly'], default: 'daily' } },
        { name: 'from', in: 'query', schema: isoDate, description: 'Default: 30 days ago.' },
        { name: 'to', in: 'query', schema: isoDate, description: 'Default: now.' },
      ],
      responses: {
        200: { description: 'Report', content: json(ref('SalesReport')) },
        400: errorResponse('Bad dates', 'from and to must be valid dates'),
        401: errorResponse('Not logged in', 'Missing bearer token'),
        403: errorResponse('Attendants cannot see reports', 'Merchant admin access required'),
      },
    },
  },

  '/api/reports/debtors': {
    get: {
      tags: ['Reports'],
      summary: 'Customers who owe money (FR-14)',
      description: 'Debt = opening balance + credit sales − repayments, largest first. Admin only.',
      security: bearer,
      responses: {
        200: { description: 'Report', content: json(ref('DebtorsReport')) },
        401: errorResponse('Not logged in', 'Missing bearer token'),
        403: errorResponse('Attendants cannot see reports', 'Merchant admin access required'),
      },
    },
  },
};

function buildOpenApiSpec(serverUrl) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Isoko POS API',
      version: '1.0.0',
      description: [
        'Cloud API for the Isoko POS mobile app (Mobile Point of Sale & Credit Management, Kigali City Market).',
        '',
        'The phone works offline and keeps its own database. This API registers shops, logs staff in, and syncs records between phones.',
        '',
        '**Try it:** call `POST /api/auth/login`, copy the `token`, click **Authorize** and paste it.',
      ].join('\n'),
    },
    servers: [{ url: serverUrl || '/', description: serverUrl ? 'This server' : 'Same host' }],
    tags: [
      { name: 'System' },
      { name: 'Auth', description: 'Register, log in, forgot PIN' },
      { name: 'Sync', description: 'Offline-first sync between phones and the cloud' },
      { name: 'Reports', description: 'Admin reports' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
      schemas,
    },
    paths,
  };
}

module.exports = { buildOpenApiSpec };

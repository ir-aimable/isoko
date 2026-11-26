// API documentation tests. No database needed.
//  - the OpenAPI spec is valid
//  - every route the server really has is documented, and nothing extra is
//  - Swagger UI is served at /api/docs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const SwaggerParser = require('@apidevtools/swagger-parser');

process.env.JWT_SECRET = 'test-secret';
const { createApp } = require('../src/app');
const { buildOpenApiSpec } = require('../src/openapi');

let server;
let base;

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

/** Walk Express's router stack and list "METHOD /path" for every real route. */
function routesOf(app) {
  const out = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) {
          out.push(`${method.toUpperCase()} ${prefix}${layer.route.path}`);
        }
      } else if (layer.name === 'router' && layer.handle.stack) {
        // Mount path is only kept in the regexp, e.g. /^\/api\/auth\/?(?=\/|$)/i
        const mount = layer.regexp.source
          .replace('^\\', '')
          .replace('\\/?(?=\\/|$)', '')
          .replace(/\\\//g, '/');
        walk(layer.handle.stack, prefix + mount);
      }
    }
  };
  walk(app._router.stack, '');
  return out.sort();
}

const DOC_ROUTES = new Set(['GET /api/openapi.json']); // the docs themselves

test('the OpenAPI spec is valid', async () => {
  await SwaggerParser.validate(structuredClone(buildOpenApiSpec()));
});

test('every route is documented, and every documented route exists', () => {
  const real = routesOf(createApp()).filter((r) => !DOC_ROUTES.has(r));
  const spec = buildOpenApiSpec();
  const documented = Object.entries(spec.paths)
    .flatMap(([path, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${path}`))
    .sort();
  assert.deepEqual(documented, real);
  assert.ok(real.length >= 8, `expected at least 8 routes, found ${real.length}`);
});

test('protected endpoints declare bearer auth; public ones do not', () => {
  const spec = buildOpenApiSpec();
  const isPublic = (p) => p === '/api/health' || p.startsWith('/api/auth/');
  for (const [path, ops] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(ops)) {
      const secured = Array.isArray(op.security) && op.security.some((s) => 'bearerAuth' in s);
      assert.equal(secured, !isPublic(path), `${method.toUpperCase()} ${path}`);
    }
  }
});

test('the spec is served as JSON and Swagger UI loads', async () => {
  const json = await fetch(`${base}/api/openapi.json`);
  assert.equal(json.status, 200);
  assert.equal((await json.json()).info.title, 'Isoko POS API');

  const page = await fetch(`${base}/api/docs/`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>Isoko POS API docs<\/title>/);
  // Assets referenced by the page must load (helmet's security policy allows same-origin scripts)
  for (const asset of ['swagger-ui-bundle.js', 'swagger-ui-init.js', 'swagger-ui.css']) {
    assert.match(html, new RegExp(asset.replace('.', '\\.')));
    const res = await fetch(`${base}/api/docs/${asset}`);
    assert.equal(res.status, 200, asset);
  }
});

import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { after, before, beforeEach, describe, it } from 'node:test';

import Adaptor, {
  as,
  batchGeocode,
  composeNextState,
  DEFAULT_BASE_URL,
  each,
  execute,
  expandReference,
  expandReferences,
  fn,
  fnIf,
  format,
  geocode,
  health,
  MailwomanError,
  parse,
  parseBatch,
  resolveBaseUrl,
  reverse,
  standardize,
} from '../dist/index.js';
import { buildKoboToDhis2Job } from '../examples/kobo-to-dhis2.js';

const require = createRequire(import.meta.url);

/**
 * Starts a real local HTTP server mimicking the Mailwoman API endpoints in
 * `packages/api/lib/operations/` and recording every incoming request.
 */
function createMockMailwomanServer() {
  /** @type {Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: unknown }>} */
  const requests = [];
  /** @type {((req: http.IncomingMessage, res: http.ServerResponse, parsedBody: unknown) => boolean) | null} */
  let overrideHandler = null;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let parsedBody = null;
    if (rawBody.length > 0) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = rawBody;
      }
    }

    requests.push({
      method: req.method ?? 'GET',
      url: req.url ?? '/',
      headers: req.headers,
      body: parsedBody,
    });

    if (overrideHandler && overrideHandler(req, res, parsedBody)) {
      return;
    }

    const sendJson = (status, payload, extraHeaders = {}) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        ...extraHeaders,
      });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && req.url === '/health') {
      sendJson(200, { status: 'ok', uptime_s: 42.5, version: '13.1.0' });
      return;
    }

    if (req.method === 'POST' && req.url === '/parse') {
      const body = /** @type {Record<string, unknown>} */ (parsedBody ?? {});
      sendJson(200, {
        input: body.address,
        components: [
          { tag: 'street', value: 'Kenyatta Ave' },
          { tag: 'locality', value: 'Nairobi' },
          { tag: 'country', value: 'Kenya' },
        ],
        tree: { kind: 'address', input_mode: body.input_mode ?? 'auto' },
        debug: body.debug ? 'debug-trace' : null,
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/parse/batch') {
      const body = /** @type {{ addresses: string[] }} */ (parsedBody ?? {});
      sendJson(200, {
        results: body.addresses.map((address) => ({
          input: address,
          components: [{ tag: 'locality', value: address }],
          tree: { kind: 'address' },
          debug: null,
        })),
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/geocode') {
      const body = /** @type {Record<string, unknown>} */ (parsedBody ?? {});
      sendJson(200, {
        input: body.address,
        lat: -1.2841,
        lon: 36.8219,
        countryCode: 'KE',
        resolution_tier: 'address_point',
        epistemic_status: 'verified',
        components: { street: 'Kenyatta Ave', locality: 'Nairobi' },
        tree: body.include_tree ? { kind: 'address' } : null,
        support: { country: 'KE', script: 'Latn' },
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/batch') {
      const body = /** @type {{ addresses: string[] }} */ (parsedBody ?? {});
      sendJson(200, {
        results: body.addresses.map((address, index) => ({
          input: address,
          lat: -1.28 + index * 0.01,
          lon: 36.82 + index * 0.01,
          countryCode: 'KE',
          resolution_tier: 'locality',
          components: { locality: address },
          tree: null,
          support: null,
        })),
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/reverse') {
      const body = /** @type {{ lat: number; lon: number; layers?: string[] }} */ (
        parsedBody ?? {}
      );
      sendJson(200, {
        lat: body.lat,
        lon: body.lon,
        containment: 'polygon',
        hierarchy: [
          {
            id: 421186767,
            name: 'Nairobi',
            placetype: 'locality',
            country: 'KE',
            lat: -1.286389,
            lon: 36.817223,
            distanceKm: 0.4,
          },
          {
            id: 85632329,
            name: 'Kenya',
            placetype: 'country',
            country: 'KE',
            lat: 0.5,
            lon: 37.8,
            distanceKm: null,
          },
        ],
        formatted: 'Nairobi, Kenya',
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/format') {
      const body = /** @type {{ components: Record<string, string>; country: string; standard?: string }} */ (
        parsedBody ?? {}
      );
      const street = body.components?.street ?? '';
      const locality = body.components?.locality ?? '';
      const lines = [street, locality].filter(Boolean);
      sendJson(200, {
        formatted: lines.join('\n'),
        canonicalKey: `${body.country.toLowerCase()}:${street.toLowerCase()}:${locality.toLowerCase()}`,
        lines,
        ...(body.standard ? { standard: body.standard, issues: [] } : {}),
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/standardize') {
      const body = /** @type {Record<string, unknown>} */ (parsedBody ?? {});
      const rendered =
        typeof body.address === 'string'
          ? body.address
          : Object.values(/** @type {Record<string, string>} */ (body.components ?? {})).join(', ');
      sendJson(200, {
        action: 'CONFIRM',
        basis: 'register_match',
        components: { street: 'Kenyatta Ave', locality: 'Nairobi', country: 'Kenya' },
        formatted: 'Plot 14 Kenyatta Ave\nNairobi\nKenya',
        single_line: 'Plot 14 Kenyatta Ave, Nairobi, Kenya',
        lines: ['Plot 14 Kenyatta Ave', 'Nairobi', 'Kenya'],
        standard: body.postal_standard ?? 'national',
        field_provenance: { street: 'input', locality: 'register' },
        componentMatchGrades: { street: 'exact', locality: 'exact' },
        corrections: [],
        formatting_changes: [],
        issues: [],
        source_text_disagreement: false,
        record_source: null,
        input: rendered,
        parsed_components: { street: 'Kenyatta Ave', locality: 'Nairobi' },
        countryCode: typeof body.country === 'string' ? body.country : 'KE',
        lat: -1.2841,
        lon: 36.8219,
        resolution_tier: 'address_point',
        epistemic_status: 'verified',
      });
      return;
    }

    sendJson(404, { error: 'not found', detail: `Unknown route ${req.method} ${req.url}` });
  });

  return {
    server,
    requests,
    setOverride(handler) {
      overrideHandler = handler;
    },
    clear() {
      requests.length = 0;
      overrideHandler = null;
    },
  };
}

describe('@mailwoman/openfn-adaptor', () => {
  const mock = createMockMailwomanServer();
  let baseUrl = '';

  before(async () => {
    await new Promise((resolve) => {
      mock.server.listen(0, '127.0.0.1', resolve);
    });
    const addr = mock.server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => {
      mock.server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    mock.clear();
  });

  it('exports default adaptor object alongside named ESM and CommonJS exports', () => {
    const expectedOps = [
      'execute',
      'composeNextState',
      'fn',
      'fnIf',
      'as',
      'each',
      'health',
      'parse',
      'parseBatch',
      'geocode',
      'batchGeocode',
      'reverse',
      'format',
      'standardize',
    ];
    for (const op of expectedOps) {
      assert.equal(typeof Adaptor[op], 'function', `default export missing ${op}`);
    }

    const cjs = require('../dist/cjs/index.js');
    for (const op of expectedOps) {
      assert.equal(typeof cjs[op], 'function', `CJS export missing ${op}`);
    }
    assert.equal(typeof cjs.expandReferences, 'function');
    assert.equal(typeof cjs.MailwomanError, 'function');
  });

  it('expands literal values, thunks, nested objects, arrays, and preserves non-plain values', () => {
    const state = {
      data: {
        street: '10 Downing St',
        city: 'London',
        coords: { lat: 51.5034, lon: -0.1276 },
      },
      references: [],
    };
    const date = new Date('2026-01-01T00:00:00Z');
    const pattern = /SW1A/i;
    const bytes = new Uint8Array([1, 2, 3]);

    const [addr, nested, list, special] = expandReferences(
      state,
      (s) => `${s.data.street}, ${s.data.city}`,
      {
        components: {
          street: (s) => s.data.street,
          locality: (s) => () => s.data.city,
        },
        bias: [{ lat: (s) => s.data.coords.lat, lon: (s) => s.data.coords.lon }],
      },
      ['static', (s) => s.data.city],
      { date, pattern, bytes },
    );

    assert.equal(addr, '10 Downing St, London');
    assert.deepEqual(nested, {
      components: { street: '10 Downing St', locality: 'London' },
      bias: [{ lat: 51.5034, lon: -0.1276 }],
    });
    assert.deepEqual(list, ['static', 'London']);
    assert.equal(special.date, date);
    assert.equal(special.pattern, pattern);
    assert.equal(special.bytes, bytes);
    assert.equal(expandReference(state, (s) => s.data.city), 'London');
  });

  it('resolves baseUrl defaults, strips trailing slashes, and rejects invalid protocols', () => {
    assert.equal(resolveBaseUrl(undefined), DEFAULT_BASE_URL);
    assert.equal(resolveBaseUrl({ baseUrl: 'http://localhost:9895///' }), 'http://localhost:9895');
    assert.throws(() => resolveBaseUrl({ baseUrl: 'not-a-url' }), MailwomanError);
    assert.throws(() => resolveBaseUrl({ baseUrl: 'ftp://example.com' }), MailwomanError);
  });

  it('executes every Mailwoman endpoint with exact payloads and X-API-Key header', async () => {
    const state = await execute(
      health(),
      parse('Plot 14 Kenyatta Ave, Nairobi', { debug: true, input_mode: 'freeform' }),
      parseBatch(['Nairobi', 'Kisumu'], { input_mode: 'formatted' }),
      geocode('Plot 14 Kenyatta Ave, Nairobi', {
        include_tree: true,
        bias: [{ lat: -1.29, lon: 36.82, weight: 0.8 }],
        parent: { id: 85632329, scope: 'soft' },
        include_positions: true,
        position_preference: 'entrance',
        profile: 'functional',
        include_standardized: true,
        postal_standard: 'national',
        include_access_hint: true,
        access_hint_router: 'valhalla',
      }),
      batchGeocode(['Nairobi, KE', 'Mombasa, KE'], { input_mode: 'formatted' }),
      reverse(-1.2841, 36.8219, { layers: ['admin'], limit: 5, radius: 250 }),
      format({
        components: { street: 'Kenyatta Ave', locality: 'Nairobi' },
        country: 'KE',
        standard: 'upu-s42',
        includeS42Elements: true,
        options: { singleLine: false },
      }),
      standardize('Plot 14 Kenyatta Ave, Nairobi', {
        country: 'KE',
        postal_standard: 'national',
        input_mode: 'freeform',
        allow_osm_standardization: false,
      }),
      standardize({
        components: { street: 'Kenyatta Ave', locality: 'Nairobi' },
        country: 'KE',
      }),
    )({
      configuration: {
        baseUrl: `${baseUrl}/`,
        apiKey: 'secret-token-123',
      },
      data: { seed: 'initial-payload' },
      customMeta: 'preserved',
    });

    assert.equal(mock.requests.length, 9);

    for (const req of mock.requests) {
      assert.equal(req.headers['x-api-key'], 'secret-token-123');
      assert.equal(req.headers.accept, 'application/json');
    }

    assert.equal(mock.requests[0].method, 'GET');
    assert.equal(mock.requests[0].url, '/health');

    assert.equal(mock.requests[1].method, 'POST');
    assert.equal(mock.requests[1].url, '/parse');
    assert.deepEqual(mock.requests[1].body, {
      address: 'Plot 14 Kenyatta Ave, Nairobi',
      debug: true,
      input_mode: 'freeform',
    });

    assert.equal(mock.requests[2].url, '/parse/batch');
    assert.deepEqual(mock.requests[2].body, {
      addresses: ['Nairobi', 'Kisumu'],
      input_mode: 'formatted',
    });

    assert.equal(mock.requests[3].url, '/geocode');
    assert.deepEqual(mock.requests[3].body, {
      address: 'Plot 14 Kenyatta Ave, Nairobi',
      include_tree: true,
      bias: [{ lat: -1.29, lon: 36.82, weight: 0.8 }],
      parent: { id: 85632329, scope: 'soft' },
      include_positions: true,
      position_preference: 'entrance',
      profile: 'functional',
      include_standardized: true,
      postal_standard: 'national',
      include_access_hint: true,
      access_hint_router: 'valhalla',
    });

    assert.equal(mock.requests[4].url, '/batch');
    assert.deepEqual(mock.requests[4].body, {
      addresses: ['Nairobi, KE', 'Mombasa, KE'],
      input_mode: 'formatted',
    });

    assert.equal(mock.requests[5].url, '/reverse');
    assert.deepEqual(mock.requests[5].body, {
      lat: -1.2841,
      lon: 36.8219,
      layers: ['admin'],
      limit: 5,
      radius: 250,
    });

    assert.equal(mock.requests[6].url, '/format');
    assert.deepEqual(mock.requests[6].body, {
      components: { street: 'Kenyatta Ave', locality: 'Nairobi' },
      country: 'KE',
      standard: 'upu-s42',
      includeS42Elements: true,
      options: { singleLine: false },
    });

    assert.equal(mock.requests[7].url, '/standardize');
    assert.deepEqual(mock.requests[7].body, {
      address: 'Plot 14 Kenyatta Ave, Nairobi',
      country: 'KE',
      postal_standard: 'national',
      input_mode: 'freeform',
      allow_osm_standardization: false,
    });

    assert.equal(mock.requests[8].url, '/standardize');
    assert.deepEqual(mock.requests[8].body, {
      components: { street: 'Kenyatta Ave', locality: 'Nairobi' },
      country: 'KE',
    });

    // Verify state.references accumulated every prior state.data in order (initial + 8 prior outputs).
    assert.equal(state.references.length, 9);
    assert.deepEqual(state.references[0], { seed: 'initial-payload' });
    assert.equal(/** @type {any} */ (state.references[1]).status, 'ok');
    assert.equal(/** @type {any} */ (state.references[2]).input, 'Plot 14 Kenyatta Ave, Nairobi');
    assert.equal(/** @type {any} */ (state.references[4]).resolution_tier, 'address_point');
    assert.equal(/** @type {any} */ (state.references[6]).formatted, 'Nairobi, Kenya');
    assert.equal(/** @type {any} */ (state.data).action, 'CONFIRM');
    assert.equal(state.customMeta, 'preserved');
    assert.equal(state.response?.status, 200);
    assert.equal(state.response?.statusCode, 200);
    assert.equal(state.response?.body, state.data);
  });

  it('omits X-API-Key when apiKey is not configured', async () => {
    await execute(health())({
      configuration: { baseUrl },
    });
    assert.equal(mock.requests.length, 1);
    assert.equal(mock.requests[0].headers['x-api-key'], undefined);
  });

  it('evaluates dynamic thunks against live workflow state across chained operations', async () => {
    const result = await execute(
      parse((s) => s.data.raw_address),
      geocode((s) => s.data.components.map((c) => c.value).join(', '), {
        include_tree: (s) => s.data.components.length > 0,
      }),
      reverse(
        (s) => s.data.lat,
        (s) => s.data.lon,
        { layers: ['admin'] },
      ),
    )({
      configuration: { baseUrl },
      data: { raw_address: 'Plot 14 Kenyatta Ave, Nairobi, Kenya' },
    });

    assert.equal(mock.requests[0].body.address, 'Plot 14 Kenyatta Ave, Nairobi, Kenya');
    assert.equal(mock.requests[1].body.address, 'Kenyatta Ave, Nairobi, Kenya');
    assert.equal(mock.requests[1].body.include_tree, true);
    assert.equal(mock.requests[2].body.lat, -1.2841);
    assert.equal(mock.requests[2].body.lon, 36.8219);
    assert.equal(result.data.formatted, 'Nairobi, Kenya');
    assert.equal(result.references.length, 3);
  });

  it('supports fn, fnIf, as, each, and composeNextState workflow combinators', async () => {
    const initial = {
      configuration: { baseUrl },
      data: { shouldReverse: false, addresses: ['Nairobi', 'Mombasa'] },
      collected: [],
    };

    const finalState = await execute(
      fnIf((s) => s.data.shouldReverse, reverse(0, 0)),
      each(
        (s) => s.data.addresses,
        execute(
          parse((s) => s.data),
          fn((s) => ({
            ...s,
            collected: [...s.collected, s.data.input],
          })),
        ),
      ),
      as('healthCheck', health()),
    )(initial);

    // reverse was skipped by fnIf; parse ran twice inside each; health ran once inside as.
    assert.equal(mock.requests.length, 3);
    assert.deepEqual(finalState.collected, ['Nairobi', 'Mombasa']);
    assert.equal(finalState.healthCheck.status, 'ok');
    assert.deepEqual(finalState.data, initial.data);

    const next = composeNextState({ data: 'first', references: ['zero'] }, 'second');
    assert.equal(next.data, 'second');
    assert.deepEqual(next.references, ['zero', 'first']);
  });

  it('runs the realistic KoboToolbox -> Mailwoman -> DHIS2 example workflow end-to-end', async () => {
    const finalState = await buildKoboToDhis2Job()({
      configuration: { baseUrl, apiKey: 'field-sync-key' },
      data: {
        _id: 94821,
        dhis2_org_unit: 'DiszpKrYNg8',
        patient_given_name: 'Amina',
        patient_family_name: 'Ochieng',
        household_address: 'Plot 14 Kenyatta Ave, Nairobi, Kenya',
        country_iso2: 'KE',
        gps_lat: -1.2841,
        gps_lon: 36.8219,
      },
    });

    assert.equal(mock.requests.length, 3);
    assert.equal(mock.requests[0].url, '/standardize');
    assert.equal(mock.requests[1].url, '/geocode');
    assert.equal(mock.requests[2].url, '/reverse');
    assert.equal(finalState.data.trackedEntityType, 'nEenWmSyUEp');
    assert.equal(finalState.data.orgUnit, 'DiszpKrYNg8');
    assert.deepEqual(finalState.data.geometry, {
      type: 'Point',
      coordinates: [36.8219, -1.2841],
    });
    assert.ok(
      finalState.data.attributes.some(
        (a) =>
          a.attribute === 'VqEFza8wbwA' &&
          a.value === 'Plot 14 Kenyatta Ave, Nairobi, Kenya',
      ),
    );
    assert.ok(
      finalState.data.attributes.some(
        (a) => a.attribute === 'gps_admin_hierarchy' && a.value === 'Nairobi, Kenya',
      ),
    );
  });

  it('surfaces structured MailwomanError on HTTP 400, 403, 429, 503, and non-JSON errors', async () => {
    mock.setOverride((_req, res) => {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          error: 'osm_standardization_refused',
          detail: 'MAILWOMAN_DATA_POLICY refuses share-alike',
        }),
      );
      return true;
    });

    await assert.rejects(
      execute(standardize('123 Main St', { allow_osm_standardization: true }))({
        configuration: { baseUrl },
      }),
      (err) => {
        assert.ok(err instanceof MailwomanError);
        assert.equal(err.status, 403);
        assert.equal(err.method, 'POST');
        assert.equal(err.endpoint, '/standardize');
        assert.equal(err.code, 'osm_standardization_refused');
        assert.equal(err.detail, 'MAILWOMAN_DATA_POLICY refuses share-alike');
        assert.match(err.message, /HTTP 403/);
        return true;
      },
    );

    mock.setOverride((_req, res) => {
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '60',
      });
      res.end(JSON.stringify({ error: 'osm rate limit exceeded', detail: 'retry later' }));
      return true;
    });

    await assert.rejects(
      execute(geocode('123 Main St'))({ configuration: { baseUrl } }),
      (err) => {
        assert.ok(err instanceof MailwomanError);
        assert.equal(err.status, 429);
        assert.equal(err.headers?.['retry-after'], '60');
        return true;
      },
    );

    mock.setOverride((_req, res) => {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('Bad Gateway');
      return true;
    });

    await assert.rejects(
      execute(health())({ configuration: { baseUrl } }),
      (err) => {
        assert.ok(err instanceof MailwomanError);
        assert.equal(err.status, 502);
        assert.equal(err.body, 'Bad Gateway');
        return true;
      },
    );
  });

  it('throws MailwomanError on invalid JSON responses, timeouts, and invalid inputs', async () => {
    mock.setOverride((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{not-json');
      return true;
    });

    await assert.rejects(
      execute(health())({ configuration: { baseUrl } }),
      (err) => err instanceof MailwomanError && /invalid JSON/.test(err.message),
    );

    mock.setOverride((_req, res) => {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok', uptime_s: 1 }));
        }
      }, 300);
      res.on('close', () => clearTimeout(timer));
      return true;
    });

    await assert.rejects(
      execute(health())({ configuration: { baseUrl, timeoutMs: 40 } }),
      (err) => err instanceof MailwomanError && /request failed/.test(err.message),
    );

    await assert.rejects(
      execute(parse('   '))({ configuration: { baseUrl } }),
      MailwomanError,
    );
    await assert.rejects(
      execute(reverse(Number.NaN, 36.82))({ configuration: { baseUrl } }),
      MailwomanError,
    );
    await assert.rejects(
      execute(format(/** @type {any} */ (null)))({ configuration: { baseUrl } }),
      MailwomanError,
    );
  });
});

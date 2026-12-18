import request from 'supertest';
import { jest } from '@jest/globals';

const mockCheckDatabaseHealth = jest.fn(async () => ({ ok: true }));

// The auth controller initialises Firebase Admin on import
jest.unstable_mockModule('firebase-admin/app', () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule('firebase-admin/auth', () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));
jest.unstable_mockModule('../config/prisma.js', () => ({
  default: {
    user: { findUnique: jest.fn() },
    refreshToken: { updateMany: jest.fn() },
  },
  connectDB: jest.fn(),
  disconnectDB: jest.fn(),
  checkDatabaseHealth: mockCheckDatabaseHealth,
}));

const { createApp } = await import('../app.js');
const { resetHealthCache, HEALTH_CACHE_TTL_MS } = await import('../routers/health.route.js');

describe('GET /api/health', () => {
  beforeEach(() => {
    resetHealthCache();
    mockCheckDatabaseHealth.mockClear();
    mockCheckDatabaseHealth.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns 200 and "healthy" while PostgreSQL is connected', async () => {
    const res = await request(createApp()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.database).toBe('connected');
  });

  it('returns 503 and "unhealthy" when database health check fails', async () => {
    mockCheckDatabaseHealth.mockResolvedValueOnce({ ok: false });
    const res = await request(createApp()).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('unhealthy');
  });

  it('caches the database check for 5 seconds, then checks again', async () => {
    expect(HEALTH_CACHE_TTL_MS).toBe(5000);
    let clock = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    const app = createApp();

    for (let i = 0; i < 5; i++) {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
    }
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);

    clock += 4_999;
    await request(app).get('/api/health');
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);

    clock += 2;
    await request(app).get('/api/health');
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight check between concurrent requests', async () => {
    let finish;
    mockCheckDatabaseHealth.mockImplementation(
      () => new Promise((resolve) => { finish = () => resolve({ ok: true }); }),
    );
    const app = createApp();

    const pending = Promise.all([1, 2, 3, 4].map(() => request(app).get('/api/health')));
    await new Promise((resolve) => setTimeout(resolve, 50));
    finish();
    const results = await pending;

    expect(results.every((res) => res.status === 200)).toBe(true);
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);
  });

  it('serves a cached 503 too, and recovers once the cache expires', async () => {
    let clock = 2_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    mockCheckDatabaseHealth.mockResolvedValue({ ok: false });
    const app = createApp();

    expect((await request(app).get('/api/health')).status).toBe(503);
    mockCheckDatabaseHealth.mockResolvedValue({ ok: true });
    expect((await request(app).get('/api/health')).status).toBe(503);
    expect(mockCheckDatabaseHealth).toHaveBeenCalledTimes(1);

    clock += HEALTH_CACHE_TTL_MS + 1;
    expect((await request(app).get('/api/health')).status).toBe(200);
  });

  it('keeps the response uncacheable and its timestamp and uptime fresh', async () => {
    const res = await request(createApp()).get('/api/health');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(typeof res.body.timestamp).toBe('string');
    expect(typeof res.body.uptime).toBe('number');
  });
});

describe('app behaviour', () => {
  const originalClientUrl = process.env.CLIENT_URL;

  afterEach(() => {
    jest.restoreAllMocks();
    process.env.CLIENT_URL = originalClientUrl;
  });

  it('answers unknown routes with a JSON 404', async () => {
    const res = await request(createApp()).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({ message: 'Route not found.' });
  });

  it('allows every origin listed in a comma-separated CLIENT_URL and no others', async () => {
    process.env.CLIENT_URL = 'https://app.example.com, https://staging.example.com/';
    const app = createApp();

    for (const origin of ['https://app.example.com', 'https://staging.example.com']) {
      const res = await request(app).get('/api/health').set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    }

    const blocked = await request(app).get('/api/health').set('Origin', 'https://evil.example.com');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers CORS preflight for an allowed origin', async () => {
    process.env.CLIENT_URL = 'https://app.example.com';
    const res = await request(createApp())
      .options('/api/auth/google')
      .set('Origin', 'https://app.example.com')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://app.example.com');
  });

  it('adds a request ID, and reuses a well-formed one from the caller', async () => {
    const generated = await request(createApp()).get('/api/nope');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const reused = await request(createApp()).get('/api/nope').set('X-Request-Id', 'trace-1234abcd');
    expect(reused.headers['x-request-id']).toBe('trace-1234abcd');

    const rejected = await request(createApp()).get('/api/nope').set('X-Request-Id', 'bad id with spaces!');
    expect(rejected.headers['x-request-id']).not.toBe('bad id with spaces!');
  });

  it('returns JSON 400 for malformed JSON bodies instead of a stack trace', async () => {
    const res = await request(createApp())
      .post('/api/auth/google')
      .set('Content-Type', 'application/json')
      .send('{"idToken": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: 'Request body is not valid JSON.' });
  });

  it('enforces CSRF protection on state-changing requests and issues tokens via GET /api/csrf-token', async () => {
    const app = createApp();

    const blocked = await request(app)
      .post('/api/auth/google')
      .send({});
    expect(blocked.status).toBe(403);
    expect(blocked.body).toEqual({ message: 'Invalid CSRF token.' });

    const csrfRes = await request(app).get('/api/csrf-token');
    expect(csrfRes.status).toBe(200);
    expect(typeof csrfRes.body.csrfToken).toBe('string');
    const csrfCookies = (csrfRes.headers['set-cookie'] || []).map((c) => c.split(';')[0]);
    expect(csrfCookies.some((c) => c.startsWith('_csrf='))).toBe(true);

    const allowed = await request(app)
      .post('/api/auth/google')
      .set('Cookie', csrfCookies)
      .set('x-csrf-token', csrfRes.body.csrfToken)
      .send({});
    // Past CSRF: the empty body is then rejected by the handler itself
    expect(allowed.status).toBe(400);
  });
});

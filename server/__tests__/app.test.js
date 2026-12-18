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

describe('GET /api/health', () => {
  beforeEach(() => {
    mockCheckDatabaseHealth.mockResolvedValue({ ok: true });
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

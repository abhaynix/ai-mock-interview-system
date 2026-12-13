import request from 'supertest';
import mongoose from 'mongoose';
import { jest } from '@jest/globals';

// The auth controller initialises Firebase Admin on import
jest.unstable_mockModule('firebase-admin/app', () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule('firebase-admin/auth', () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));

const { createApp } = await import('../app.js');

// Mongoose's readyState is a non-configurable getter over _readyState, so it
// cannot be spied on. Set the backing field (no events fire) and restore it.
const originalReadyState = mongoose.connection._readyState;
const setReadyState = (value) => {
  mongoose.connection._readyState = value;
};

describe('GET /api/health', () => {
  afterEach(() => {
    mongoose.connection._readyState = originalReadyState;
  });

  it('returns 200 and "healthy" while MongoDB is connected', async () => {
    setReadyState(1);
    const res = await request(createApp()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.database).toBe('connected');
  });

  it.each([0, 2, 3])('returns 503 and "unhealthy" when readyState is %i', async (state) => {
    setReadyState(state);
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
});

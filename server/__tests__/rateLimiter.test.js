import request from 'supertest';
import express from 'express';
import { jest } from '@jest/globals';

// The auth router pulls in the controller, which initialises Firebase and Prisma
jest.unstable_mockModule('firebase-admin/app', () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule('firebase-admin/auth', () => ({ getAuth: jest.fn(() => ({})) }));
jest.unstable_mockModule('../config/prisma.js', () => ({ default: {}, prisma: {} }));

import jwt from 'jsonwebtoken';
const { authLimiter, sessionLimiter, readLimiter, aiLimiter, sessionKey } = await import('../middleware/rateLimiter.js');
const { default: authRouter } = await import('../routers/auth.route.js');

const app = express();
app.set('trust proxy', 1); // For express-rate-limit to work correctly in tests

app.get('/test-session-limit', sessionLimiter, (req, res) => {
  res.status(200).json({ message: 'Success' });
});

describe('Rate Limiter Middleware', () => {
  it('should allow requests under the limit', async () => {
    const response = await request(app).get('/test-session-limit');
    expect(response.status).toBe(200);
  });

  it('should block requests over the limit (30 requests)', async () => {
    // We already made 1 request in the previous test if run in same suite,
    // but Jest runs them fresh or we can just loop enough times.
    // sessionLimiter max is 30.

    // First 29 more requests (total 30) should pass
    for (let i = 0; i < 29; i++) {
      await request(app).get('/test-session-limit');
    }

    // 31st request should be blocked
    const response = await request(app).get('/test-session-limit');
    expect(response.status).toBe(429);
    expect(response.body.message).toBe('Too many requests, please try again later');
  });
});

describe('sessionLimiter key', () => {
  it('separates users who share one IP, and falls back to the IP', () => {
    expect(sessionKey({ userId: 'a', ip: '10.0.0.1' })).not.toBe(sessionKey({ userId: 'b', ip: '10.0.0.1' }));
    expect(sessionKey({ ip: '10.0.0.1' })).toBe('10.0.0.1');
  });

  it('extracts the user id from a valid access cookie before isAuth runs and ignores invalid tokens', () => {
    const prevSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-session-key-secret';
    try {
      const uid1 = '11111111-1111-4111-8111-111111111111';
      const uid2 = '22222222-2222-4222-8222-222222222222';
      const tok1 = jwt.sign({ userId: uid1, type: 'access' }, process.env.JWT_SECRET);
      const tok2 = jwt.sign({ userId: uid2, type: 'access' }, process.env.JWT_SECRET);
      const badTok = jwt.sign({ userId: uid1, type: 'refresh' }, process.env.JWT_SECRET);

      expect(sessionKey({ cookies: { token: tok1 }, ip: '10.0.0.1' })).toBe(`user:${uid1}`);
      expect(sessionKey({ cookies: { token: tok2 }, ip: '10.0.0.1' })).toBe(`user:${uid2}`);
      expect(sessionKey({ cookies: { token: badTok }, ip: '10.0.0.1' })).toBe('10.0.0.1');
      expect(sessionKey({ cookies: { token: 'not-a-jwt' }, ip: '10.0.0.1' })).toBe('10.0.0.1');
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });
});

describe('authLimiter', () => {
  const authApp = express();
  authApp.set('trust proxy', 1);
  authApp.post('/fail', authLimiter, (req, res) => res.status(401).json({ message: 'nope' }));
  authApp.post('/ok', authLimiter, (req, res) => res.status(200).json({ ok: true }));

  it('does not count successful sign-ins', async () => {
    for (let i = 0; i < 25; i++) {
      const res = await request(authApp).post('/ok').set('X-Forwarded-For', '203.0.113.9');
      expect(res.status).toBe(200);
    }
  });

  it('blocks an IP after 20 failures with a clear JSON 429, without affecting other IPs', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await request(authApp).post('/fail').set('X-Forwarded-For', '203.0.113.20');
      expect(res.status).toBe(401);
    }
    const blocked = await request(authApp).post('/fail').set('X-Forwarded-For', '203.0.113.20');
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/too many failed sign-in attempts/i);
    expect(blocked.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    const other = await request(authApp).post('/fail').set('X-Forwarded-For', '203.0.113.21');
    expect(other.status).toBe(401);
  });

  it('is only on the sign-in POSTs, not on passive auth routes', () => {
    const firstHandler = (method, path) =>
      authRouter.stack.find((l) => l.route?.path === path && l.route.methods[method]).route.stack[0].handle;

    expect(firstHandler('post', '/google')).toBe(authLimiter);
    expect(firstHandler('post', '/demo')).toBe(authLimiter);
    for (const [method, path] of [['get', '/session'], ['get', '/me'], ['post', '/refresh'], ['post', '/logout']]) {
      expect(firstHandler(method, path)).toBe(readLimiter);
    }
  });
});

describe('readLimiter and aiLimiter', () => {
  const splitApp = express();
  splitApp.set('trust proxy', 1);
  splitApp.get('/read', readLimiter, (req, res) => res.status(200).json({ ok: true }));
  splitApp.post('/ai', aiLimiter, (req, res) => res.status(200).json({ ok: true }));

  const ipHeader = (ip) => ({ 'X-Forwarded-For': ip });

  it('limits AI calls to 20 per minute with a clear 429', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await request(splitApp).post('/ai').set(ipHeader('198.51.100.10'));
      expect(res.status).toBe(200);
    }
    const blocked = await request(splitApp).post('/ai').set(ipHeader('198.51.100.10'));
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/AI requests/i);
  });

  it('keeps browsing and AI budgets separate for the same client', async () => {
    // The previous test used up this IP's AI budget; browsing must be unaffected
    for (let i = 0; i < 60; i++) {
      const res = await request(splitApp).get('/read').set(ipHeader('198.51.100.10'));
      expect(res.status).toBe(200);
    }
    // And exhausting browsing for another IP leaves its AI budget untouched
    for (let i = 0; i < 120; i++) {
      await request(splitApp).get('/read').set(ipHeader('198.51.100.11'));
    }
    expect((await request(splitApp).get('/read').set(ipHeader('198.51.100.11'))).status).toBe(429);
    expect((await request(splitApp).post('/ai').set(ipHeader('198.51.100.11'))).status).toBe(200);
  });

  it('rate limits each client IP on its own, not the proxy', async () => {
    const other = await request(splitApp).post('/ai').set(ipHeader('198.51.100.12'));
    expect(other.status).toBe(200);
  });
});

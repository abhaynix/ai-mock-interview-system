import request from 'supertest';
import { rateLimit } from 'express-rate-limit';
import express from 'express';
import cookieParser from 'cookie-parser';
import csurf from 'csurf';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { jest } from '@jest/globals';
import { createMockPrisma } from './helpers/mockPrisma.js';

const mockPrisma = createMockPrisma();
jest.unstable_mockModule('../config/prisma.js', () => ({
  default: mockPrisma,
  prisma: mockPrisma,
  connectDB: jest.fn(),
  disconnectDB: jest.fn(),
  checkDatabaseHealth: jest.fn(async () => ({ ok: true })),
}));

const mockVerifyIdToken = jest.fn();
jest.unstable_mockModule('firebase-admin/app', () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));

jest.unstable_mockModule('firebase-admin/auth', () => ({
  getAuth: jest.fn(() => ({
    verifyIdToken: mockVerifyIdToken,
  })),
}));

const { googleAuth, refreshAuth, logOut, getMe } = await import('../controllers/auth.controller.js');
const { getCurrentUser } = await import('../controllers/user.controller.js');
const { default: isAuth, optionalAuth } = await import('../middleware/isAuth.js');
const {
  getCsrfCookieOptions,
} = await import('../middleware/csrf.js');

// Generous: only here so the test routes mirror production (every auth route is rate limited)
const testLimiter = rateLimit({ windowMs: 60 * 1000, limit: 100000, standardHeaders: false, legacyHeaders: false });

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json());

app.get('/api/csrf-token', testLimiter, (req, res) => {
  res.status(200).json({ csrfToken: req.csrfToken() });
});
app.post('/api/auth/google', testLimiter, googleAuth);
app.post('/api/auth/refresh', testLimiter, refreshAuth);
app.post('/api/auth/logout', testLimiter, optionalAuth, logOut);
app.get('/api/auth/me', testLimiter, isAuth, getMe);
app.get('/api/user/current-user', testLimiter, isAuth, getCurrentUser);
app.use((err, _req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN') {
    return res.status(403).json({ message: 'Invalid CSRF token.' });
  }
  return next(err);
});

async function csrfHeaders(cookies = []) {
  const csrfRes = await request(app).get('/api/csrf-token').set('Cookie', cookies);
  const csrfCookies = (csrfRes.headers['set-cookie'] || []).map((c) => c.split(';')[0]);
  return {
    Cookie: [...cookies, ...csrfCookies],
    'x-csrf-token': csrfRes.body.csrfToken,
  };
}

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

const extractCookies = (res) => {
  const raw = res.headers['set-cookie'] || [];
  const map = {};
  for (const header of raw) {
    const [pair] = header.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx)] = pair.slice(idx + 1);
    }
  }
  return map;
};

beforeAll(() => {
  process.env.JWT_SECRET = 'test-secret-key-123';
});

beforeEach(() => {
  mockPrisma.__reset();
  jest.clearAllMocks();
});

describe('Authentication & Session Lifecycle Hardening (PostgreSQL/Prisma)', () => {
  describe('POST /api/auth/google', () => {
    it('should reject a missing idToken with 400 and an invalid one with 401', async () => {
      const missingRes = await request(app)
        .post('/api/auth/google')
        .set(await csrfHeaders())
        .send({});
      expect(missingRes.status).toBe(400);

      mockVerifyIdToken.mockRejectedValue(new Error('Invalid Firebase token'));
      const invalidRes = await request(app)
        .post('/api/auth/google')
        .set(await csrfHeaders())
        .send({ idToken: 'bad-token' });
      expect(invalidRes.status).toBe(401);
    });

    it('should reject unverified Firebase email with 401', async () => {
      mockVerifyIdToken.mockResolvedValue({
        email: 'unverified@example.com',
        email_verified: false,
        uid: 'uid-unverified',
      });

      const res = await request(app)
        .post('/api/auth/google')
        .set(await csrfHeaders())
        .send({ idToken: 'valid-token' });
      expect(res.status).toBe(401);
    });

    it('should reject deactivated users with 403', async () => {
      await mockPrisma.user.create({
        data: {
          name: 'Banned User',
          email: 'banned@example.com',
          isActive: false,
          firebaseUid: 'uid123',
        },
      });

      mockVerifyIdToken.mockResolvedValue({
        email: 'banned@example.com',
        email_verified: true,
        uid: 'uid123',
        name: 'Banned User',
        picture: 'pic.jpg',
      });

      const response = await request(app)
        .post('/api/auth/google')
        .set(await csrfHeaders())
        .send({ idToken: 'valid-token' });

      expect(response.status).toBe(403);
      expect(response.body.message).toBe('This account has been deactivated.');
    });

    it('should create user with 100 credits + credit ledger grant, trust Firebase claims, and issue UUID JWT + refreshToken', async () => {
      mockVerifyIdToken.mockResolvedValue({
        email: 'newuser@example.com',
        email_verified: true,
        uid: 'uid456',
        name: 'Firebase Name',
        picture: 'https://example.com/firebase-pic.jpg',
      });

      const response = await request(app)
        .post('/api/auth/google')
        .set(await csrfHeaders())
        .send({
          idToken: 'valid-token',
          name: 'Attacker Name',
          photo: 'https://evil.example/attacker.jpg',
          credits: 99999,
        });

      expect(response.status).toBe(200);
      expect(response.body.name).toBe('Firebase Name');
      expect(response.body.picture).toBe('https://example.com/firebase-pic.jpg');
      expect(response.body.credits).toBe(100);
      expect(response.body.id).toMatch(/^[0-9a-f-]{36}$/i);

      const cookies = extractCookies(response);
      expect(cookies.token).toBeTruthy();
      expect(cookies.refreshToken).toBeTruthy();

      const decodedAccess = jwt.verify(cookies.token, process.env.JWT_SECRET);
      const decodedRefresh = jwt.verify(cookies.refreshToken, process.env.JWT_SECRET);
      expect(decodedAccess.type).toBe('access');
      expect(decodedAccess.userId).toBe(response.body.id);
      expect(decodedRefresh.type).toBe('refresh');

      const txns = await mockPrisma.creditTransaction.findMany({ where: { userId: response.body.id } });
      expect(txns).toHaveLength(1);
      expect(txns[0].amount).toBe(100);
      expect(txns[0].transactionType).toBe('initial_grant');

      const storedTokens = await mockPrisma.refreshToken.findMany({ where: { userId: response.body.id } });
      expect(storedTokens).toHaveLength(1);
      expect(storedTokens[0].tokenHash).toBe(hashToken(cookies.refreshToken));
    });
  });

  describe('GET /api/user/current-user and GET /api/auth/me', () => {
    it('should reject unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/user/current-user');
      expect(res.status).toBe(401);
    });

    it('should reject deactivated users, clear cookies, and revoke active refresh tokens', async () => {
      const user = await mockPrisma.user.create({
        data: {
          name: 'Banned User',
          email: 'banned@example.com',
          isActive: false,
        },
      });
      await mockPrisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken('some-token'),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });

      const accessToken = jwt.sign(
        { userId: user.id, role: 'user', type: 'access' },
        process.env.JWT_SECRET,
      );

      const response = await request(app)
        .get('/api/user/current-user')
        .set('Cookie', [`token=${accessToken}`]);

      expect(response.status).toBe(401);
      const cookies = response.headers['set-cookie'] || [];
      expect(cookies.some((c) => c.startsWith('token=;'))).toBe(true);
      expect(cookies.some((c) => c.startsWith('refreshToken=;'))).toBe(true);

      const tokens = await mockPrisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(tokens[0].revokedAt).not.toBeNull();
    });

    it('should return active user without sensitive fields on /current-user and /me', async () => {
      const user = await mockPrisma.user.create({
        data: {
          name: 'Active User',
          email: 'active@example.com',
          firebaseUid: 'secret-uid',
          isActive: true,
          credits: 75,
        },
      });

      const accessToken = jwt.sign(
        { userId: user.id, role: 'user', type: 'access' },
        process.env.JWT_SECRET,
      );

      const currentRes = await request(app)
        .get('/api/user/current-user')
        .set('Cookie', [`token=${accessToken}`]);
      expect(currentRes.status).toBe(200);
      expect(currentRes.body.name).toBe('Active User');
      expect(currentRes.body.credits).toBe(75);
      expect(currentRes.body.isActive).toBeUndefined();
      expect(currentRes.body.firebaseUid).toBeUndefined();

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [`token=${accessToken}`]);
      expect(meRes.status).toBe(200);
      expect(meRes.body.email).toBe('active@example.com');
    });
  });

  describe('POST /api/auth/refresh (Rotation & Reuse Prevention)', () => {
    it('should rotate tokens for active users and revoke all tokens on reuse', async () => {
      const user = await mockPrisma.user.create({
        data: {
          name: 'Active User',
          email: 'active@example.com',
          isActive: true,
        },
      });
      const oldRefresh = jwt.sign(
        { userId: user.id, role: 'user', type: 'refresh', jti: 'jti-1' },
        process.env.JWT_SECRET,
      );

      await mockPrisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(oldRefresh),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });

      const response = await request(app)
        .post('/api/auth/refresh')
        .set(await csrfHeaders([`refreshToken=${oldRefresh}`]));

      expect(response.status).toBe(200);
      expect(response.body.name).toBe('Active User');

      const cookies = extractCookies(response);
      expect(cookies.token).toBeTruthy();
      expect(cookies.refreshToken).toBeTruthy();
      expect(cookies.refreshToken).not.toBe(oldRefresh);

      // Reusing old refresh token must fail and revoke all active refresh tokens
      const reuseRes = await request(app)
        .post('/api/auth/refresh')
        .set(await csrfHeaders([`refreshToken=${oldRefresh}`]));
      expect(reuseRes.status).toBe(401);

      const allTokens = await mockPrisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(allTokens.every((t) => t.revokedAt !== null)).toBe(true);
    });

    it('should reject deactivated users and clear cookies on refresh', async () => {
      const user = await mockPrisma.user.create({
        data: {
          name: 'Deactivated User',
          email: 'inactive@example.com',
          isActive: false,
        },
      });
      const refreshToken = jwt.sign(
        { userId: user.id, role: 'user', type: 'refresh' },
        process.env.JWT_SECRET,
      );
      await mockPrisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(refreshToken),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });

      const response = await request(app)
        .post('/api/auth/refresh')
        .set(await csrfHeaders([`refreshToken=${refreshToken}`]));

      expect(response.status).toBe(403);
      expect(response.body.message).toBe('This account has been deactivated.');
      const cookies = response.headers['set-cookie'] || [];
      expect(cookies.some((c) => c.startsWith('token=;'))).toBe(true);
      expect(cookies.some((c) => c.startsWith('refreshToken=;'))).toBe(true);
    });

    it('should reject access tokens passed as refreshToken', async () => {
      const user = await mockPrisma.user.create({
        data: {
          name: 'Active User',
          email: 'active2@example.com',
          isActive: true,
        },
      });

      const accessToken = jwt.sign(
        { userId: user.id, type: 'access' },
        process.env.JWT_SECRET,
      );

      const response = await request(app)
        .post('/api/auth/refresh')
        .set(await csrfHeaders([`refreshToken=${accessToken}`]));

      expect(response.status).toBe(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should clear cookies and revoke stored refresh tokens', async () => {
      const user = await mockPrisma.user.create({
        data: {
          name: 'User',
          email: 'logout@example.com',
        },
      });
      const accessToken = jwt.sign(
        { userId: user.id, role: 'user', type: 'access' },
        process.env.JWT_SECRET,
      );
      const refreshToken = jwt.sign(
        { userId: user.id, role: 'user', type: 'refresh' },
        process.env.JWT_SECRET,
      );
      await mockPrisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(refreshToken),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });

      const response = await request(app)
        .post('/api/auth/logout')
        .set(await csrfHeaders([`token=${accessToken}`, `refreshToken=${refreshToken}`]));

      expect(response.status).toBe(200);
      const cookies = response.headers['set-cookie'] || [];
      expect(cookies.some((c) => c.startsWith('token=;'))).toBe(true);
      expect(cookies.some((c) => c.startsWith('refreshToken=;'))).toBe(true);

      const tokens = await mockPrisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(tokens[0].revokedAt).not.toBeNull();
    });
  });
});

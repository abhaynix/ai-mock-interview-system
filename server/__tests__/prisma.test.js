import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { jest } from '@jest/globals';
import { createMockPrisma } from './helpers/mockPrisma.js';

const mockPrisma = createMockPrisma();
jest.unstable_mockModule('../config/prisma.js', () => ({
  default: mockPrisma,
  prisma: mockPrisma,
  connectDB: jest.fn(),
  disconnectDB: jest.fn(),
  checkDatabaseHealth: async () => {
    try {
      await mockPrisma.$queryRaw`SELECT 1`;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  },
}));

const mockAskAi = jest.fn();
jest.unstable_mockModule('../services/openRouter.service.js', () => ({
  askAi: mockAskAi,
  transcribeAudio: jest.fn(async () => ''),
  parseAiJson: (raw) => JSON.parse(raw),
}));

const healthRouter = (await import('../routers/health.route.js')).default;
const interviewRouter = (await import('../routers/interview.route.js')).default;
const {
  doubleCsrfProtection,
  generateCsrfToken,
  invalidCsrfTokenError,
} = await import('../middleware/csrf.js');

const app = express();
app.use(cookieParser());
app.use(doubleCsrfProtection);
app.use(express.json());
app.get('/api/csrf-token', (req, res) => {
  res.status(200).json({ csrfToken: generateCsrfToken(req, res) });
});
app.use('/api', healthRouter);
app.use('/api/interview', interviewRouter);
app.use((err, _req, res, next) => {
  if (err === invalidCsrfTokenError || err.code === 'EBADCSRFTOKEN') {
    return res.status(403).json({ message: 'Invalid CSRF token.' });
  }
  return next(err);
});

async function csrfHeaders(cookies = []) {
  const csrfRes = await request(app).get('/api/csrf-token').set('Cookie', cookies);
  const csrfCookie = (csrfRes.headers['set-cookie'] || [])
    .map((c) => c.split(';')[0])
    .find((c) => c.includes('x-csrf-token='));
  return {
    Cookie: [...cookies, ...(csrfCookie ? [csrfCookie] : [])],
    'x-csrf-token': csrfRes.body.csrfToken,
  };
}

const USER_ID = '33333333-3333-4333-8333-333333333333';

beforeAll(() => {
  process.env.JWT_SECRET = 'test-prisma-secret';
});

beforeEach(() => {
  mockPrisma.__reset();
  jest.clearAllMocks();
});

describe('PostgreSQL / Prisma Relational & Transaction Integrity', () => {
  it('GET /api/health should report database health status', async () => {
    const okRes = await request(app).get('/api/health');
    expect(okRes.status).toBe(200);
    expect(okRes.body.database).toBe('connected');

    mockPrisma.__setHealth(false);
    const downRes = await request(app).get('/api/health');
    expect(downRes.status).toBe(503);
    expect(downRes.body.database).toBe('disconnected');
  });

  it('should enforce unique email and firebaseUid constraints', async () => {
    await mockPrisma.user.create({
      data: {
        id: USER_ID,
        name: 'Alice',
        email: 'alice@example.com',
        firebaseUid: 'fb-uid-1',
      },
    });

    await expect(
      mockPrisma.user.create({
        data: { name: 'Alice Clone', email: 'alice@example.com', firebaseUid: 'fb-uid-2' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    await expect(
      mockPrisma.user.create({
        data: { name: 'Other', email: 'other@example.com', firebaseUid: 'fb-uid-1' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('should handle concurrent interview generations safely without negative credits', async () => {
    await mockPrisma.user.create({
      data: {
        id: USER_ID,
        name: 'Concurrent User',
        email: 'concurrent@example.com',
        credits: 50,
        isActive: true,
      },
    });

    mockAskAi.mockResolvedValue(
      JSON.stringify({
        questions: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'],
      }),
    );

    const token = jwt.sign({ userId: USER_ID, role: 'user', type: 'access' }, process.env.JWT_SECRET);

    const headers = await csrfHeaders([`token=${token}`]);
    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/interview/generate-question')
        .set(headers)
        .send({ role: 'Backend Engineer', experience: '3 years', mode: 'Technical', requestId: 'req-a' }),
      request(app)
        .post('/api/interview/generate-question')
        .set(headers)
        .send({ role: 'Backend Engineer', experience: '3 years', mode: 'Technical', requestId: 'req-b' }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 400]);

    const user = await mockPrisma.user.findUnique({ where: { id: USER_ID } });
    expect(user.credits).toBe(0);

    const txns = await mockPrisma.creditTransaction.findMany({ where: { userId: USER_ID } });
    expect(txns).toHaveLength(1);
    expect(txns[0].amount).toBe(-50);
  });

  it('should roll back entire transaction if a step fails mid-transaction', async () => {
    await mockPrisma.user.create({
      data: {
        id: USER_ID,
        name: 'Rollback User',
        email: 'rollback@example.com',
        credits: 100,
      },
    });

    await expect(
      mockPrisma.$transaction(async (tx) => {
        await tx.user.updateMany({
          where: { id: USER_ID, credits: { gte: 50 } },
          data: { credits: { decrement: 50 } },
        });
        await tx.interview.create({
          data: {
            userId: USER_ID,
            role: 'DevOps',
            experienceLevel: 'Senior',
            interviewType: 'SystemDesign',
          },
        });
        throw new Error('Simulated DB failure');
      }),
    ).rejects.toThrow('Simulated DB failure');

    const user = await mockPrisma.user.findUnique({ where: { id: USER_ID } });
    expect(user.credits).toBe(100);
    expect(await mockPrisma.interview.count()).toBe(0);
  });
});

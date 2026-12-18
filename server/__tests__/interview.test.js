import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import csurf from 'csurf';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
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

const mockAskAi = jest.fn();
jest.unstable_mockModule('../services/openRouter.service.js', () => ({
  askAi: mockAskAi,
  transcribeAudio: jest.fn(async () => ''),
  parseAiJson: (rawText) => {
    const cleaned = String(rawText || '')
      .replace(/^\s*```(?:json)?\s*/i, '')
      .replace(/\s*```\s*$/i, '')
      .trim();
    return JSON.parse(cleaned);
  },
}));

const mockGetCachedResume = jest.fn(async () => null);
const mockSetCachedResume = jest.fn(async () => {});
jest.unstable_mockModule('../services/resumeCache.js', () => ({
  getCachedResumeExtraction: mockGetCachedResume,
  cacheResumeExtraction: mockSetCachedResume,
}));

// PDF text is extracted in a worker thread, so mock the service that starts it.
// The worker itself is covered by pdfText.test.js.
const mockExtractPdfText = jest.fn();
jest.unstable_mockModule('../services/pdfText.js', () => ({
  extractPdfText: mockExtractPdfText,
}));

const interviewRouter = (await import('../routers/interview.route.js')).default;
const resumeRouter = (await import('../routers/resume.route.js')).default;
const {
  aiLimiter,
  readLimiter,
  sessionLimiter,
} = await import('../middleware/rateLimiter.js');
const {
  getCsrfCookieOptions,
} = await import('../middleware/csrf.js');

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json({ limit: '256kb' }));
app.get('/api/csrf-token', (req, res) => {
  res.status(200).json({ csrfToken: req.csrfToken() });
});
app.use('/api/interview', interviewRouter);
app.use('/api/resume', resumeRouter);
app.use((err, req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN') {
    return res.status(403).json({ message: 'Invalid CSRF token.' });
  }
  if (err.message === 'Only PDF files are allowed') {
    return res.status(400).json({ message: err.message });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'File exceeds the 5MB size limit.' });
  }
  return res.status(500).json({ message: 'Internal server error.' });
});

async function csrfHeaders(cookies = []) {
  const csrfRes = await request(app).get('/api/csrf-token').set('Cookie', cookies);
  const csrfCookies = (csrfRes.headers['set-cookie'] || []).map((c) => c.split(';')[0]);
  return {
    Cookie: [...cookies, ...csrfCookies],
    'x-csrf-token': csrfRes.body.csrfToken,
  };
}

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';

const makeCookie = (userId = USER_ID) => {
  const token = jwt.sign({ userId, role: 'user', type: 'access' }, process.env.JWT_SECRET);
  return [`token=${token}`];
};

const cleanupPublic = () => {
  if (fs.existsSync('public')) {
    for (const file of fs.readdirSync('public')) {
      if (file !== '.gitkeep') {
        try {
          fs.unlinkSync(path.join('public', file));
        } catch {
          // ignore
        }
      }
    }
  }
};

beforeAll(() => {
  process.env.JWT_SECRET = 'test-interview-secret';
});

afterAll(() => {
  cleanupPublic();
});

describe('Interview & Resume API End-to-End Tests (PostgreSQL/Prisma)', () => {
  beforeEach(async () => {
    for (const limiter of [aiLimiter, readLimiter, sessionLimiter]) {
      for (const key of [`user:${USER_ID}`, `user:${OTHER_USER_ID}`, '127.0.0.1', '::ffff:127.0.0.1']) {
        limiter.resetKey?.(key);
      }
    }
    mockPrisma.__reset();
    await mockPrisma.user.create({
      data: {
        id: USER_ID,
        name: 'John Doe',
        email: 'john@example.com',
        credits: 100,
        isActive: true,
      },
    });
    jest.clearAllMocks();
    cleanupPublic();
  });

  describe('Authorization Enforcement', () => {
    it('should return 401 for unauthenticated requests to protected interview routes', async () => {
      const res = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders())
        .send({ role: 'Frontend', experience: '2 years', mode: 'Technical' });
      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/resume/analyze and /api/interview/resume', () => {
    it('should parse PDF resume, persist resume metadata without temp path, and clean up uploaded file', async () => {
      mockExtractPdfText.mockResolvedValue('Jane Doe Senior React Engineer Built Analytics Dashboard');
      mockAskAi.mockResolvedValue(
        JSON.stringify({
          role: 'Senior React Engineer',
          experience: '5 years',
          projects: ['Analytics Dashboard'],
          skills: ['React', 'TypeScript'],
        }),
      );

      const buffer = Buffer.from('%PDF-1.4 valid pdf bytes');
      const response = await request(app)
        .post('/api/resume/analyze')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', buffer, { filename: 'resume.pdf', contentType: 'application/pdf' });

      expect(response.status).toBe(200);
      expect(response.body.resumeId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(response.body.role).toBe('Senior React Engineer');
      expect(response.body.experience).toBe('5 years');
      expect(response.body.skills).toEqual(['React', 'TypeScript']);
      expect(response.body.resumeText).toContain('Jane Doe');
      expect(fs.readdirSync('public').filter((f) => f !== '.gitkeep')).toHaveLength(0);

      const stored = await mockPrisma.resume.findUnique({ where: { id: response.body.resumeId } });
      expect(stored.originalFileName).toBe('resume.pdf');
      expect(stored.storageKey).toBeNull();
    });

    it('stores a fresh extraction in the resume cache', async () => {
      mockExtractPdfText.mockResolvedValue('Cache Miss Resume Text');
      const extraction = { role: 'Engineer', experience: '3 years', projects: [], skills: ['Go'] };
      mockAskAi.mockResolvedValue(JSON.stringify(extraction));

      const response = await request(app)
        .post('/api/resume/analyze')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', Buffer.from('%PDF-1.4 valid pdf bytes'), {
          filename: 'resume.pdf',
          contentType: 'application/pdf',
        });

      expect(response.status).toBe(200);
      expect(mockGetCachedResume).toHaveBeenCalledWith('Cache Miss Resume Text');
      expect(mockAskAi).toHaveBeenCalledTimes(1);
      expect(mockSetCachedResume).toHaveBeenCalledWith('Cache Miss Resume Text', extraction);
    });

    it('serves a cache hit without calling the AI', async () => {
      mockExtractPdfText.mockResolvedValue('Cache Hit Resume Text');
      mockGetCachedResume.mockResolvedValueOnce({
        role: 'Cached Engineer',
        experience: '7 years',
        projects: ['Cached Project'],
        skills: ['Rust'],
      });

      const response = await request(app)
        .post('/api/resume/analyze')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', Buffer.from('%PDF-1.4 valid pdf bytes'), {
          filename: 'resume.pdf',
          contentType: 'application/pdf',
        });

      expect(response.status).toBe(200);
      expect(response.body.role).toBe('Cached Engineer');
      expect(mockAskAi).not.toHaveBeenCalled();
      expect(mockSetCachedResume).not.toHaveBeenCalled();
    });

    it('returns 503 with Retry-After when the AI concurrency cap rejects the request', async () => {
      mockExtractPdfText.mockResolvedValue('Busy Resume Text');
      const busy = new Error('AI service is busy. Please retry shortly.');
      busy.status = 503;
      busy.retryAfterSeconds = 5;
      mockAskAi.mockRejectedValue(busy);

      const response = await request(app)
        .post('/api/resume/analyze')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', Buffer.from('%PDF-1.4 valid pdf bytes'), {
          filename: 'resume.pdf',
          contentType: 'application/pdf',
        });

      expect(response.status).toBe(503);
      expect(response.headers['retry-after']).toBe('5');
    });

    it('should reject spoofed non-PDF content even with .pdf extension and clean up file', async () => {
      const fakeBuffer = Buffer.from('NOT A REAL PDF FILE');
      const response = await request(app)
        .post('/api/interview/resume')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', fakeBuffer, { filename: 'fake.pdf', contentType: 'application/pdf' });

      expect(response.status).toBe(400);
      expect(mockAskAi).not.toHaveBeenCalled();
      expect(fs.readdirSync('public').filter((f) => f !== '.gitkeep')).toHaveLength(0);
    });

    it('should clean up uploaded file when AI analysis fails', async () => {
      mockExtractPdfText.mockResolvedValue('Some resume text');
      const aiErr = new Error('AI service request failed.');
      aiErr.status = 503;
      mockAskAi.mockRejectedValue(aiErr);

      const buffer = Buffer.from('%PDF-1.4 valid pdf bytes');
      const response = await request(app)
        .post('/api/resume/analyze')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', buffer, { filename: 'resume.pdf', contentType: 'application/pdf' });

      expect(response.status).toBe(503);
      expect(fs.readdirSync('public').filter((f) => f !== '.gitkeep')).toHaveLength(0);
    });

    it('should reject deactivated (403) and nonexistent (404) users and delete uploaded file', async () => {
      await mockPrisma.user.update({ where: { id: USER_ID }, data: { isActive: false } });
      const buffer = Buffer.from('%PDF-1.4 dummy pdf content');

      const bannedRes = await request(app)
        .post('/api/interview/resume')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', buffer, { filename: 'resume.pdf', contentType: 'application/pdf' });
      expect(bannedRes.status).toBe(403);
      expect(fs.readdirSync('public').filter((f) => f !== '.gitkeep')).toHaveLength(0);

      await mockPrisma.user.deleteMany();
      const missingRes = await request(app)
        .post('/api/interview/resume')
        .set(await csrfHeaders(makeCookie()))
        .attach('resume', buffer, { filename: 'resume.pdf', contentType: 'application/pdf' });
      expect(missingRes.status).toBe(404);
      expect(fs.readdirSync('public').filter((f) => f !== '.gitkeep')).toHaveLength(0);
    });
  });

  describe('POST /api/interview/generate-question & Credits', () => {
    it('should generate 5 questions, map mode, atomically deduct 50 credits, and record credit transaction', async () => {
      mockAskAi.mockResolvedValue(
        JSON.stringify({
          questions: [
            'Tell me about a time you resolved a challenging team disagreement.',
            'How do you prioritize conflicting deadlines on a product launch?',
            'Describe a project where you took ownership of an ambiguous problem.',
            'How have you handled critical feedback from a teammate or manager?',
            'Walk me through a high-stakes decision you made under uncertainty.',
          ],
        }),
      );

      const response = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({
          role: 'Frontend Developer',
          experience: '3 years',
          mode: 'Behavioral',
          projects: ['Project A'],
          skills: ['React'],
          requestId: 'req-unique-1',
        });

      expect(response.status).toBe(200);
      expect(response.body.questions).toHaveLength(5);
      expect(response.body.questions[0].difficulty).toBe('easy');
      expect(response.body.questions[4].difficulty).toBe('hard');
      expect(response.body.creditLeft).toBe(50);

      const saved = await mockPrisma.interview.findUnique({ where: { id: response.body.interviewId } });
      expect(saved.interviewType).toBe('HR');

      const txns = await mockPrisma.creditTransaction.findMany({ where: { userId: USER_ID } });
      expect(txns).toHaveLength(1);
      expect(txns[0].amount).toBe(-50);
      expect(txns[0].transactionType).toBe('interview_deduction');

      // Duplicate requestId must be idempotent and NOT double-charge credits
      const retryRes = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({
          role: 'Frontend Developer',
          experience: '3 years',
          mode: 'Behavioral',
          projects: ['Project A'],
          skills: ['React'],
          requestId: 'req-unique-1',
        });

      expect(retryRes.status).toBe(200);
      expect(retryRes.body.interviewId).toBe(response.body.interviewId);
      expect(retryRes.body.creditLeft).toBe(50);
      expect(mockAskAi).toHaveBeenCalledTimes(1);

      const dbUser = await mockPrisma.user.findUnique({ where: { id: USER_ID } });
      expect(dbUser.credits).toBe(50);
    });

    it('should NOT deduct credits or create an interview if AI fails or returns invalid schema', async () => {
      const aiErr = new Error('AI service request failed.');
      aiErr.status = 503;
      mockAskAi.mockRejectedValueOnce(aiErr);

      const failRes = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: 'Backend Dev', experience: '2 years', mode: 'Technical' });

      expect(failRes.status).toBe(503);
      expect((await mockPrisma.user.findUnique({ where: { id: USER_ID } })).credits).toBe(100);
      expect(await mockPrisma.interview.count()).toBe(0);

      mockAskAi.mockResolvedValueOnce(JSON.stringify({ questions: ['Only one question'] }));
      const badSchemaRes = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: 'Backend Dev', experience: '2 years', mode: 'Technical' });

      expect(badSchemaRes.status).toBe(502);
      expect((await mockPrisma.user.findUnique({ where: { id: USER_ID } })).credits).toBe(100);
      expect(await mockPrisma.interview.count()).toBe(0);
    });

    it('should reject when user has fewer than 50 credits', async () => {
      await mockPrisma.user.update({ where: { id: USER_ID }, data: { credits: 25 } });

      const response = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: 'Backend Dev', experience: '2 years', mode: 'Technical' });

      expect(response.status).toBe(400);
      expect(mockAskAi).not.toHaveBeenCalled();
    });

    it('should validate invalid role, mode, and array fields', async () => {
      const badRole = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: '', experience: '3 years', mode: 'Technical' });
      expect(badRole.status).toBe(400);

      const longRole = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: 'a'.repeat(101), experience: '3 years', mode: 'Technical' });
      expect(longRole.status).toBe(400);

      const badMode = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: 'Frontend', experience: '3 years', mode: 'InvalidMode' });
      expect(badMode.status).toBe(400);

      const badProjects = await request(app)
        .post('/api/interview/generate-question')
        .set(await csrfHeaders(makeCookie()))
        .send({ role: 'Frontend', experience: '3 years', mode: 'Technical', projects: 'bad' });
      expect(badProjects.status).toBe(400);
    });
  });

  describe('POST /api/interview/submit-answer', () => {
    it('should evaluate answer, clamp scores, sanitize XSS, save suggestedAnswer, and reject duplicates', async () => {
      const interview = await mockPrisma.interview.create({
        data: {
          userId: USER_ID,
          role: 'Frontend',
          experienceLevel: 'Junior',
          interviewType: 'Technical',
          totalQuestions: 1,
        },
      });
      const question = await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: 'What is React virtual DOM?',
          difficulty: 'easy',
          timeLimit: 60,
          questionOrder: 0,
          category: 'Technical',
        },
      });

      mockAskAi.mockResolvedValue(
        '```json\n' +
          JSON.stringify({
            technicalAccuracy: 12,
            relevance: 9,
            completeness: 8,
            communication: -2,
            confidence: 7,
            finalScore: 9,
            feedback: "<script>alert('xss')</script>Clear core explanation.",
            strengths: ['Accurate definition'],
            weaknesses: ['Could mention reconciliation'],
            suggestions: ['Explain fiber diffing'],
            suggestedAnswer: 'The virtual DOM is a lightweight in-memory tree representation.',
          }) +
          '\n```',
      );

      const response = await request(app)
        .post('/api/interview/submit-answer')
        .set(await csrfHeaders(makeCookie()))
        .send({
          interviewId: interview.id,
          questionIndex: 0,
          answer: 'It is an in-memory representation of the DOM.',
          timeTaken: 15,
          answerType: 'voice',
        });

      expect(response.status).toBe(200);
      expect(response.body.score).toBe(9);
      expect(response.body.suggestedAnswer).toContain('lightweight in-memory tree');

      const answers = await mockPrisma.answer.findMany({ where: { questionId: question.id } });
      expect(answers).toHaveLength(1);
      expect(answers[0].technicalAccuracy).toBe(10);
      expect(answers[0].communicationQuality).toBe(0);
      expect(answers[0].answerType).toBe('voice');
      expect(answers[0].feedback).not.toContain('<script>');

      // Duplicate submission to same questionIndex should return 409
      const dupRes = await request(app)
        .post('/api/interview/submit-answer')
        .set(await csrfHeaders(makeCookie()))
        .send({
          interviewId: interview.id,
          questionIndex: 0,
          answer: 'Trying again',
          timeTaken: 15,
        });
      expect(dupRes.status).toBe(409);
    });

    it('should enforce ownership and handle unanswered / time-limit-exceeded cases', async () => {
      const interview = await mockPrisma.interview.create({
        data: {
          userId: USER_ID,
          role: 'Frontend',
          experienceLevel: 'Junior',
          interviewType: 'Technical',
          totalQuestions: 2,
        },
      });
      await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: 'Q1',
          difficulty: 'easy',
          timeLimit: 60,
          questionOrder: 0,
          category: 'Technical',
        },
      });
      await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: 'Q2',
          difficulty: 'easy',
          timeLimit: 60,
          questionOrder: 1,
          category: 'Technical',
        },
      });

      const forbiddenRes = await request(app)
        .post('/api/interview/submit-answer')
        .set(await csrfHeaders(makeCookie(OTHER_USER_ID)))
        .send({ interviewId: interview.id, questionIndex: 0, answer: 'Hack' });
      expect([403, 404]).toContain(forbiddenRes.status);

      const blankRes = await request(app)
        .post('/api/interview/submit-answer')
        .set(await csrfHeaders(makeCookie()))
        .send({ interviewId: interview.id, questionIndex: 0, answer: '   ' });
      expect(blankRes.status).toBe(200);
      expect(blankRes.body.score).toBe(0);
      expect(blankRes.body.feedback).toBe('No answer provided');

      const timeoutRes = await request(app)
        .post('/api/interview/submit-answer')
        .set(await csrfHeaders(makeCookie()))
        .send({ interviewId: interview.id, questionIndex: 1, answer: 'Late answer', timeTaken: 95 });
      expect(timeoutRes.status).toBe(200);
      expect(timeoutRes.body.score).toBe(0);
      expect(timeoutRes.body.feedback).toBe('Time limit exceeded');
      expect(mockAskAi).not.toHaveBeenCalled();
    });

    it('should reject invalid UUIDs, out-of-bounds index, and malformed AI evaluation JSON', async () => {
      const interview = await mockPrisma.interview.create({
        data: {
          userId: USER_ID,
          role: 'Frontend',
          experienceLevel: 'Junior',
          interviewType: 'Technical',
          totalQuestions: 1,
        },
      });
      await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: 'Q1',
          difficulty: 'easy',
          timeLimit: 60,
          questionOrder: 0,
          category: 'Technical',
        },
      });

      expect(
        (
          await request(app)
            .post('/api/interview/submit-answer')
            .set(await csrfHeaders(makeCookie()))
            .send({ interviewId: 'not-a-uuid', questionIndex: 0, answer: 'A' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app)
            .post('/api/interview/submit-answer')
            .set(await csrfHeaders(makeCookie()))
            .send({ interviewId: interview.id, questionIndex: 9, answer: 'A' })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app)
            .post('/api/interview/submit-answer')
            .set(await csrfHeaders(makeCookie()))
            .send({ interviewId: interview.id, questionIndex: 0, answer: 'a'.repeat(5001) })
        ).status,
      ).toBe(400);

      mockAskAi.mockResolvedValue('not valid json');
      const badJsonRes = await request(app)
        .post('/api/interview/submit-answer')
        .set(await csrfHeaders(makeCookie()))
        .send({ interviewId: interview.id, questionIndex: 0, answer: 'Valid answer', timeTaken: 10 });
      expect(badJsonRes.status).toBe(502);
    });
  });

  describe('POST /api/interview/finish, Report, History & Dashboard', () => {
    it('should finalize idempotently, enforce ownership, and serve report, history, and dashboard', async () => {
      const interview = await mockPrisma.interview.create({
        data: {
          userId: USER_ID,
          role: 'Fullstack Engineer',
          experienceLevel: 'Mid-level',
          interviewType: 'Technical',
          totalQuestions: 2,
        },
      });
      const q1 = await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: 'Q1',
          difficulty: 'easy',
          timeLimit: 60,
          questionOrder: 0,
          category: 'Technical',
        },
      });
      await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: 'Q2',
          difficulty: 'medium',
          timeLimit: 90,
          questionOrder: 1,
          category: 'Technical',
        },
      });
      await mockPrisma.answer.create({
        data: {
          questionId: q1.id,
          userId: USER_ID,
          answerText: 'Ans 1',
          score: 8,
          confidence: 9,
          communicationQuality: 7,
          technicalAccuracy: 8,
          relevance: 9,
          completeness: 7,
          strengths: ['Good structure'],
          weaknesses: ['Missed edge case'],
          suggestions: ['Review caching'],
          suggestedAnswer: 'Model answer 1',
          status: 'evaluated',
        },
      });

      const otherFinish = await request(app)
        .post('/api/interview/finish')
        .set(await csrfHeaders(makeCookie(OTHER_USER_ID)))
        .send({ interviewId: interview.id });
      expect([403, 404]).toContain(otherFinish.status);

      const finishRes = await request(app)
        .post('/api/interview/finish')
        .set(await csrfHeaders(makeCookie()))
        .send({ interviewId: interview.id });

      expect(finishRes.status).toBe(200);
      expect(finishRes.body.finalScore).toBe('4.0');
      expect(finishRes.body.totalScore).toBe(8);
      expect(finishRes.body.maxScore).toBe(20);
      expect(finishRes.body.answeredQuestions).toBe(1);
      expect(finishRes.body.unansweredQuestions).toBe(1);
      expect(finishRes.body.overallStrengths).toEqual(['Good structure']);
      expect(finishRes.body.areasToImprove).toEqual(['Missed edge case']);
      expect(finishRes.body.recommendedTopics).toEqual(['Review caching']);
      expect(finishRes.body.questionWiseScore[0].suggestedAnswer).toBe('Model answer 1');
      expect(finishRes.body.questionWiseScore[1].feedback).toBe('No answer provided');

      const secondFinish = await request(app)
        .post('/api/interview/finish')
        .set(await csrfHeaders(makeCookie()))
        .send({ interviewId: interview.id });
      expect(secondFinish.status).toBe(200);
      expect(secondFinish.body.finalScore).toBe('4.0');

      const reportRes = await request(app)
        .get(`/api/interview/${interview.id}`)
        .set('Cookie', makeCookie());
      expect(reportRes.status).toBe(200);
      expect(reportRes.body.role).toBe('Fullstack Engineer');

      const otherReportRes = await request(app)
        .get(`/api/interview/${interview.id}`)
        .set('Cookie', makeCookie(OTHER_USER_ID));
      expect(otherReportRes.status).toBe(403);

      const historyRes = await request(app)
        .get('/api/interview/history?page=1&limit=10')
        .set('Cookie', makeCookie());
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.items).toHaveLength(1);
      expect(historyRes.body.total).toBe(1);

      const dashboardRes = await request(app)
        .get('/api/interview/dashboard')
        .set('Cookie', makeCookie());
      expect(dashboardRes.status).toBe(200);
      expect(dashboardRes.body.totalInterviews).toBe(1);
      expect(dashboardRes.body.completedInterviews).toBe(1);
      expect(dashboardRes.body.averageScore).toBe(4);
      expect(dashboardRes.body.credits).toBe(100);
    });
  });
});

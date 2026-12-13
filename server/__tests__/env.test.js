import { validateEnv, assertEnv, REQUIRED_ENV } from '../config/env.js';

const validEnv = () => ({
  NODE_ENV: 'development',
  MONGODB_URL: 'mongodb://localhost:27017/test',
  JWT_SECRET: 'dev-secret',
  CLIENT_URL: 'http://localhost:5173',
  GEMINI_API_KEY: 'AIzaSyExampleExampleExampleExample00',
  FIREBASE_PROJECT_ID: 'proj',
  FIREBASE_CLIENT_EMAIL: 'svc@proj.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n',
});

describe('validateEnv', () => {
  it('accepts a complete environment', () => {
    expect(validateEnv(validEnv())).toEqual([]);
    expect(() => assertEnv(validEnv())).not.toThrow();
  });

  it.each(REQUIRED_ENV)('reports %s when it is missing', (name) => {
    const env = validEnv();
    delete env[name];
    const problems = validateEnv(env);
    expect(problems.some((p) => p.startsWith(name))).toBe(true);
  });

  it('treats blank values as missing', () => {
    const env = { ...validEnv(), JWT_SECRET: '   ' };
    expect(validateEnv(env)).toEqual(['JWT_SECRET is required but not set.']);
  });

  it('lists every problem in a single error', () => {
    expect(() => assertEnv({})).toThrow(/MONGODB_URL[\s\S]*JWT_SECRET[\s\S]*CLIENT_URL[\s\S]*GEMINI_API_KEY/);
  });

  it('never echoes secret values in messages', () => {
    const env = { ...validEnv(), NODE_ENV: 'production', JWT_SECRET: 'short-secret-value' };
    expect(validateEnv(env).join('\n')).not.toContain('short-secret-value');
  });

  it('accepts several comma-separated CLIENT_URL origins and rejects bad ones', () => {
    const ok = { ...validEnv(), CLIENT_URL: 'https://a.example.com, https://b.example.com/' };
    expect(validateEnv(ok)).toEqual([]);

    const bad = { ...validEnv(), CLIENT_URL: 'https://a.example.com,not-a-url' };
    expect(validateEnv(bad)).toEqual(['CLIENT_URL contains an invalid URL: "not-a-url".']);
  });

  it('rejects a FIREBASE_PRIVATE_KEY that is not a PEM key', () => {
    const env = { ...validEnv(), FIREBASE_PRIVATE_KEY: 'definitely-not-a-key' };
    const problems = validateEnv(env);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/FIREBASE_PRIVATE_KEY does not look like a PEM/);
  });

  it('validates MONGODB_URL scheme, PORT and COOKIE_SAME_SITE', () => {
    const env = { ...validEnv(), MONGODB_URL: 'http://x', PORT: '99999', COOKIE_SAME_SITE: 'sometimes' };
    expect(validateEnv(env)).toHaveLength(3);
  });

  it('enforces a strong, non-placeholder JWT_SECRET only in production', () => {
    const weak = { ...validEnv(), JWT_SECRET: 'your-super-secret-jwt-key-change-in-production' };
    expect(validateEnv(weak)).toEqual([]);

    const prodWeak = { ...weak, NODE_ENV: 'production' };
    expect(validateEnv(prodWeak).some((p) => /placeholder/.test(p))).toBe(true);

    const prodShort = { ...validEnv(), NODE_ENV: 'production', JWT_SECRET: 'abc' };
    expect(validateEnv(prodShort).some((p) => /at least 32/.test(p))).toBe(true);

    const prodGood = { ...validEnv(), NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(48) };
    expect(validateEnv(prodGood)).toEqual([]);
  });
});

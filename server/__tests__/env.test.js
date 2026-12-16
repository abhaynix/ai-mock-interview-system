import fs from 'fs';
import path from 'path';
import { validateEnv, assertEnv, validateStartupConfig, REQUIRED_ENV } from '../config/env.js';
import { getCookieOptions } from '../config/cookies.js';

const validEnv = () => ({
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/test?sslmode=require',
  JWT_ACCESS_SECRET: 'dev-secret',
  CLIENT_URL: 'http://localhost:5173',
  GEMINI_API_KEY: 'AIzaSyExampleExampleExampleExample00',
  FIREBASE_PROJECT_ID: 'proj',
  FIREBASE_CLIENT_EMAIL: 'svc@proj.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n',
});

describe('Environment Initialization & Startup Validation', () => {
  it('should import ./config/loadEnv.js as the first import in server.js', () => {
    const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.js'), 'utf8');
    const firstNonEmptyLine = serverSource
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith('//'));
    expect(firstNonEmptyLine).toBe('import "./config/loadEnv.js";');
  });

  it('accepts a complete environment', () => {
    expect(validateEnv(validEnv())).toEqual([]);
    expect(() => assertEnv(validEnv())).not.toThrow();
    expect(validateStartupConfig(validEnv())).toEqual({ valid: true, errors: [] });
  });

  it.each(['GROQ_API_KEY', 'OPENROUTER_API_KEY'])(
    'accepts %s when Gemini is not configured',
    (providerKey) => {
      const env = { ...validEnv(), GEMINI_API_KEY: '', [providerKey]: 'provider-key' };
      expect(validateEnv(env)).toEqual([]);
    },
  );

  it('accepts a placeholder Gemini key when another provider is configured in production', () => {
    const env = {
      ...validEnv(),
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      GEMINI_API_KEY: 'your-gemini-api-key',
      GROQ_API_KEY: 'configured-groq-key',
    };
    expect(validateEnv(env)).toEqual([]);
  });

  it('still requires at least one configured AI provider', () => {
    const env = { ...validEnv(), GEMINI_API_KEY: '' };
    expect(validateEnv(env)).toContain('GEMINI_API_KEY is required but not set.');
  });

  it.each(REQUIRED_ENV)('reports %s when it is missing', (name) => {
    const env = validEnv();
    delete env[name];
    const problems = validateEnv(env);
    expect(problems.some((p) => p.startsWith(name))).toBe(true);
  });

  it('treats blank JWT secrets as missing', () => {
    const env = { ...validEnv(), JWT_ACCESS_SECRET: '   ', JWT_SECRET: '   ' };
    expect(validateEnv(env)).toEqual(['JWT_ACCESS_SECRET (or JWT_SECRET) is required but not set.']);
  });

  it('lists every problem in a single error', () => {
    expect(() => assertEnv({})).toThrow(/DATABASE_URL[\s\S]*CLIENT_URL[\s\S]*GEMINI_API_KEY/);
  });

  it('never echoes secret values in messages', () => {
    const env = { ...validEnv(), NODE_ENV: 'production', JWT_ACCESS_SECRET: 'short-secret-value' };
    expect(validateEnv(env).join('\n')).not.toContain('short-secret-value');
  });

  it('accepts several comma-separated CLIENT_URL origins and rejects bad ones', () => {
    const ok = { ...validEnv(), CLIENT_URL: 'https://a.example.com, https://b.example.com/' };
    expect(validateEnv(ok)).toEqual([]);

    const bad = { ...validEnv(), CLIENT_URL: 'https://a.example.com,not-a-url' };
    expect(validateEnv(bad).some((p) => p.includes('CLIENT_URL'))).toBe(true);
  });

  it('validates PORT range', () => {
    const badPort = validateStartupConfig({ ...validEnv(), PORT: '99999' });
    expect(badPort.valid).toBe(false);
    expect(badPort.errors).toContain('PORT must be an integer between 1 and 65535.');
  });

  it('configures cookie security based on NODE_ENV', () => {
    expect(getCookieOptions({ NODE_ENV: 'development' })).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
    expect(getCookieOptions({ NODE_ENV: 'production' })).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
  });
});

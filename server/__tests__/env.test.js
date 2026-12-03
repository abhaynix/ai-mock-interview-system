import fs from 'fs';
import path from 'path';
import { validateStartupConfig } from '../config/env.js';
import { getCookieOptions } from '../config/cookies.js';

describe('Phase 1: Environment Initialization & Startup Validation', () => {
  it('should import ./config/env.js as the first import in server.js', () => {
    const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.js'), 'utf8');
    const firstNonEmptyLine = serverSource
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith('//'));
    expect(firstNonEmptyLine).toBe('import "./config/env.js";');
  });

  it('should require DATABASE_URL and JWT secret without making optional integrations mandatory', () => {
    const missingBoth = validateStartupConfig({});
    expect(missingBoth.valid).toBe(false);
    expect(missingBoth.errors).toContain('DATABASE_URL environment variable is required.');
    expect(missingBoth.errors).toContain(
      'JWT_ACCESS_SECRET (or JWT_SECRET) environment variable is required.',
    );

    const minimalValid = validateStartupConfig({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      JWT_ACCESS_SECRET: 'access-secret',
    });
    expect(minimalValid.valid).toBe(true);
    expect(minimalValid.errors).toEqual([]);
  });

  it('should validate PORT range and require CLIENT_URL in production', () => {
    const badPort = validateStartupConfig({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      JWT_SECRET: 'secret',
      PORT: '99999',
    });
    expect(badPort.valid).toBe(false);
    expect(badPort.errors).toContain('PORT must be a valid integer between 1 and 65535.');

    const prodNoClient = validateStartupConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      JWT_ACCESS_SECRET: 'secret',
    });
    expect(prodNoClient.valid).toBe(false);
    expect(prodNoClient.errors).toContain(
      'CLIENT_URL environment variable is required in production.',
    );

    const prodValid = validateStartupConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      JWT_ACCESS_SECRET: 'secret',
      CLIENT_URL: 'https://app.prepvisor.example',
      PORT: '8000',
    });
    expect(prodValid.valid).toBe(true);
  });

  it('should configure cookie security based on NODE_ENV', () => {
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

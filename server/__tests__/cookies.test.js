import { getCookieOptions, getTokenCookieOptions, getRefreshCookieOptions } from '../config/cookies.js';

const original = { NODE_ENV: process.env.NODE_ENV, COOKIE_SAME_SITE: process.env.COOKIE_SAME_SITE };

afterEach(() => {
  process.env.NODE_ENV = original.NODE_ENV;
  if (original.COOKIE_SAME_SITE === undefined) delete process.env.COOKIE_SAME_SITE;
  else process.env.COOKIE_SAME_SITE = original.COOKIE_SAME_SITE;
});

describe('auth cookie options', () => {
  it('is httpOnly, lax and not secure outside production', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.COOKIE_SAME_SITE;
    expect(getCookieOptions()).toEqual({ httpOnly: true, secure: false, sameSite: 'lax', path: '/' });
  });

  it('is httpOnly, secure and SameSite=None in production', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.COOKIE_SAME_SITE;
    expect(getCookieOptions()).toEqual({ httpOnly: true, secure: true, sameSite: 'none', path: '/' });
  });

  it('reads NODE_ENV on every call, not once at import time', () => {
    process.env.NODE_ENV = 'development';
    expect(getCookieOptions().secure).toBe(false);
    process.env.NODE_ENV = 'production';
    expect(getCookieOptions().secure).toBe(true);
  });

  it('lets same-site deployments opt into lax, and keeps Secure with SameSite=None', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SAME_SITE = 'lax';
    expect(getCookieOptions()).toMatchObject({ sameSite: 'lax', secure: true });

    process.env.NODE_ENV = 'development';
    process.env.COOKIE_SAME_SITE = 'none';
    expect(getCookieOptions()).toMatchObject({ sameSite: 'none', secure: true });
  });

  it('adds lifetimes on top of the same attributes so cookies can be cleared consistently', () => {
    process.env.NODE_ENV = 'production';
    const base = getCookieOptions();
    expect(getTokenCookieOptions()).toEqual({ ...base, maxAge: 7 * 24 * 60 * 60 * 1000 });
    expect(getRefreshCookieOptions()).toEqual({ ...base, maxAge: 30 * 24 * 60 * 60 * 1000 });
  });
});

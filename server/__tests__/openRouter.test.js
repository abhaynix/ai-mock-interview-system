import { jest } from '@jest/globals';

const mockPost = jest.fn();

// Mock axios before importing askAi
jest.unstable_mockModule('axios', () => ({
  default: {
    post: mockPost,
  },
}));

const { askAi } = await import('../services/openRouter.service.js');

describe('openRouter Service (askAi) Security Hardening', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should make a post request with a strict timeout configuration', async () => {
    mockPost.mockResolvedValue({
      data: {
        candidates: [
          {
            content: { parts: [{ text: 'Mocked AI Response' }] },
          },
        ],
      },
    });

    const messages = [{ role: 'user', content: 'Hello' }];
    const response = await askAi(messages);

    expect(response).toBe('Mocked AI Response');
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith(
      expect.stringContaining('generativelanguage.googleapis.com/v1beta/models/'),
      expect.objectContaining({
        contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
        generationConfig: { thinkingConfig: { thinkingLevel: 'low' } },
      }),
      expect.objectContaining({
        timeout: 45000,
        headers: expect.any(Object),
      })
    );
  });

  it('should throw an error if the request fails or times out', async () => {
    mockPost.mockRejectedValue(new Error('Timeout / Network Error'));

    const messages = [{ role: 'user', content: 'Hello' }];
    await expect(askAi(messages)).rejects.toThrow('Gemini API Error');
  });

  it('should throw an error if messages parameter is empty or invalid', async () => {
    await expect(askAi([])).rejects.toThrow('Message array is empty.');
    await expect(askAi(null)).rejects.toThrow('Message array is empty.');
  });
});

describe('openRouter Service (askAi) resilience', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPost.mockReset();
    process.env.AI_RETRY_DELAY_MS = '0';
    process.env.GEMINI_API_KEY = 'AIzaSySecretSecretSecretSecret1234567';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const okResponse = { data: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } };
  const httpError = (status, message = 'upstream problem', headers = {}) =>
    Object.assign(new Error(`Request failed with status code ${status}`), {
      response: { status, headers, data: { error: { message } } },
    });

  it.each([429, 500, 503])('retries a transient %i and returns the second answer', async (status) => {
    mockPost.mockRejectedValueOnce(httpError(status)).mockResolvedValueOnce(okResponse);

    await expect(askAi([{ role: 'user', content: 'hi' }])).resolves.toBe('ok');
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('gives up after two retries and keeps the upstream status for callers', async () => {
    mockPost.mockRejectedValue(httpError(429, 'quota exceeded'));

    await expect(askAi([{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      message: 'Gemini API Error',
      status: 429,
      upstreamMessage: 'quota exceeded',
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
  });

  it.each([400, 401, 403, 404])('does not retry a non-transient %i', async (status) => {
    mockPost.mockRejectedValue(httpError(status));

    await expect(askAi([{ role: 'user', content: 'hi' }])).rejects.toThrow('Gemini API Error');
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('does not retry when there is no response at all (e.g. timeout)', async () => {
    mockPost.mockRejectedValue(Object.assign(new Error('timeout of 45000ms exceeded'), { code: 'ECONNABORTED' }));

    await expect(askAi([{ role: 'user', content: 'hi' }])).rejects.toThrow('Gemini API Error');
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('uses AI_TIMEOUT_MS when set', async () => {
    delete process.env.AI_REQUEST_TIMEOUT_MS;
    process.env.AI_TIMEOUT_MS = '25000';
    mockPost.mockResolvedValue(okResponse);

    await askAi([{ role: 'user', content: 'hi' }]);

    expect(mockPost).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ timeout: 25000 })
    );
  });

  it('still honours the older AI_REQUEST_TIMEOUT_MS name, and AI_TIMEOUT_MS wins when both are set', async () => {
    delete process.env.AI_TIMEOUT_MS;
    process.env.AI_REQUEST_TIMEOUT_MS = '15000';
    mockPost.mockResolvedValue(okResponse);
    await askAi([{ role: 'user', content: 'hi' }]);
    expect(mockPost).toHaveBeenLastCalledWith(expect.any(String), expect.any(Object), expect.objectContaining({ timeout: 15000 }));

    process.env.AI_TIMEOUT_MS = '25000';
    await askAi([{ role: 'user', content: 'hi' }]);
    expect(mockPost).toHaveBeenLastCalledWith(expect.any(String), expect.any(Object), expect.objectContaining({ timeout: 25000 }));
  });

  it('never leaks the API key through the error callers receive', async () => {
    const key = process.env.GEMINI_API_KEY;
    mockPost.mockRejectedValue(httpError(400, `API key ${key} is not valid`));

    const error = await askAi([{ role: 'user', content: 'hi' }]).catch((e) => e);

    expect(error.upstreamMessage).not.toContain(key);
    expect(error.upstreamMessage).toContain('[redacted]');
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(key);
  });
});

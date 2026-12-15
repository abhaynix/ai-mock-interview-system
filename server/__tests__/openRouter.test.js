import { jest } from '@jest/globals';

const mockPost = jest.fn();

jest.unstable_mockModule('axios', () => ({
  default: {
    post: mockPost,
  },
}));

const { askAi, parseAiJson } = await import('../services/openRouter.service.js');

describe('Gemini AI Service (openRouter.service.js)', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GEMINI_API_KEY = 'test-gemini-api-key';
    process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
  });

  afterAll(() => {
    process.env.GEMINI_API_KEY = originalKey;
    process.env.GEMINI_MODEL = originalModel;
  });

  it('should throw 503 when GEMINI_API_KEY is missing', async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(askAi([{ role: 'user', content: 'Hello' }])).rejects.toMatchObject({
      message: 'AI service is not configured.',
      status: 503,
    });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('should make a post request with strict timeout, JSON responseMimeType, and API key header', async () => {
    mockPost.mockResolvedValue({
      data: {
        candidates: [
          {
            content: { parts: [{ text: '{"ok": true}' }] },
          },
        ],
      },
    });

    const messages = [
      { role: 'system', content: 'Return JSON' },
      { role: 'user', content: 'Hello' },
    ];
    const response = await askAi(messages);

    expect(response).toBe('{"ok": true}');
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith(
      expect.stringContaining('generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent'),
      expect.objectContaining({
        systemInstruction: { parts: [{ text: 'Return JSON' }] },
        contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'low' },
        },
      }),
      expect.objectContaining({
        timeout: 45000,
        headers: {
          'x-goog-api-key': 'test-gemini-api-key',
          'Content-Type': 'application/json',
        },
      }),
    );
  });

  it('should handle request timeouts with 504 status', async () => {
    const timeoutErr = new Error('timeout of 45000ms exceeded');
    timeoutErr.code = 'ECONNABORTED';
    mockPost.mockRejectedValue(timeoutErr);

    await expect(askAi([{ role: 'user', content: 'Hello' }])).rejects.toMatchObject({
      message: 'AI service request timed out.',
      status: 504,
    });
  });

  it('should map upstream 429 quota errors cleanly', async () => {
    mockPost.mockRejectedValue({
      message: 'Too Many Requests',
      response: { status: 429, data: { error: { message: 'Quota exceeded' } } },
    });

    await expect(askAi([{ role: 'user', content: 'Hello' }])).rejects.toMatchObject({
      message: 'AI service request failed.',
      status: 429,
    });
  });

  it('should throw 502 when response is blocked by safety filters or empty', async () => {
    mockPost.mockResolvedValueOnce({
      data: { candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] },
    });
    await expect(askAi([{ role: 'user', content: 'Hello' }])).rejects.toMatchObject({
      message: 'AI response was blocked by safety filters.',
      status: 502,
    });

    mockPost.mockResolvedValueOnce({
      data: { candidates: [{ content: { parts: [] } }] },
    });
    await expect(askAi([{ role: 'user', content: 'Hello' }])).rejects.toMatchObject({
      message: 'AI returned an empty response.',
      status: 502,
    });
  });

  it('should throw an error if messages parameter is empty or missing user content', async () => {
    await expect(askAi([])).rejects.toThrow('Message array is empty.');
    await expect(askAi(null)).rejects.toThrow('Message array is empty.');
    await expect(askAi([{ role: 'system', content: 'Only system' }])).rejects.toThrow(
      'User message is required.',
    );
  });

  it('parseAiJson should strip markdown code fences and parse JSON', () => {
    expect(parseAiJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(() => parseAiJson('not json')).toThrow(SyntaxError);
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
      message: 'AI service request failed.',
      status: 429,
      upstreamMessage: 'quota exceeded',
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
  });

  it.each([400, 401, 403, 404])('does not retry a non-transient %i', async (status) => {
    mockPost.mockRejectedValue(httpError(status));

    await expect(askAi([{ role: 'user', content: 'hi' }])).rejects.toThrow('AI service request failed.');
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('does not retry when there is no response at all (e.g. timeout)', async () => {
    mockPost.mockRejectedValue(Object.assign(new Error('timeout of 45000ms exceeded'), { code: 'ECONNABORTED' }));

    await expect(askAi([{ role: 'user', content: 'hi' }])).rejects.toThrow('AI service request timed out.');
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

  it('falls back to GEMINI_FALLBACK_MODELS when the primary model fails with 503', async () => {
    process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
    process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.1-flash-lite, gemini-3-flash-preview';

    mockPost
      .mockRejectedValueOnce(httpError(503, 'high demand'))
      .mockRejectedValueOnce(httpError(503, 'high demand'))
      .mockRejectedValueOnce(httpError(503, 'high demand'))
      .mockResolvedValueOnce(okResponse);

    await expect(askAi([{ role: 'user', content: 'hi' }])).resolves.toBe('ok');
    expect(mockPost).toHaveBeenCalledTimes(4);
    expect(mockPost.mock.calls[0][0]).toContain('gemini-3.5-flash-lite:generateContent');
    expect(mockPost.mock.calls[3][0]).toContain('gemini-3.1-flash-lite:generateContent');
  });

  it('falls back immediately on 404 retired model when fallback models are configured', async () => {
    process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
    process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.1-flash-lite';

    mockPost
      .mockRejectedValueOnce(httpError(404, 'model not found'))
      .mockResolvedValueOnce(okResponse);

    await expect(askAi([{ role: 'user', content: 'hi' }])).resolves.toBe('ok');
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost.mock.calls[1][0]).toContain('gemini-3.1-flash-lite:generateContent');
  });
});

import { jest } from '@jest/globals';

const mockPost = jest.fn();

jest.unstable_mockModule('axios', () => ({
  default: {
    post: mockPost,
  },
}));

const { askAi, parseAiJson, transcribeAudio, resetAiProviderState } = await import(
  '../services/openRouter.service.js'
);

// Other providers (and caps) must not leak in from a developer's shell
const clearProviderEnv = () => {
  for (const name of [
    'GROQ_API_KEY',
    'GROQ_MODEL',
    'OPENROUTER_API_KEY',
    'OPENROUTER_MODEL',
    'MAX_AI_CONCURRENT',
    'MAX_TRANSCRIBE_CONCURRENT',
  ]) {
    delete process.env[name];
  }
  resetAiProviderState();
};

describe('Gemini AI Service (openRouter.service.js)', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    jest.clearAllMocks();
    clearProviderEnv();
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
    clearProviderEnv();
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

describe('multi-provider failover, cooldown and concurrency caps', () => {
  const originalEnv = { ...process.env };
  const GEMINI_URL = 'generativelanguage.googleapis.com';
  const GROQ_URL = 'api.groq.com/openai/v1/chat/completions';
  const OPENROUTER_URL = 'openrouter.ai/api/v1/chat/completions';
  const ask = () => askAi([{ role: 'user', content: 'hi' }]);

  const geminiOk = (text = 'gemini-ok') => ({
    data: { candidates: [{ content: { parts: [{ text }] } }] },
  });
  const chatOk = (text = 'chat-ok') => ({
    data: { choices: [{ message: { content: text }, finish_reason: 'stop' }] },
  });
  const httpError = (status, message = 'upstream problem') =>
    Object.assign(new Error(`Request failed with status code ${status}`), {
      response: { status, headers: {}, data: { error: { message } } },
    });
  const urlOfCall = (index) => mockPost.mock.calls[index][0];
  // Compare the parsed hostname rather than a substring, so a URL that merely
  // contains the Gemini host somewhere (path, query, userinfo) is not matched.
  const isGeminiUrl = (url) => {
    try {
      return new URL(url).hostname === GEMINI_URL;
    } catch {
      return false;
    }
  };
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  let clock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPost.mockReset();
    clearProviderEnv();
    clock = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    process.env.AI_RETRY_DELAY_MS = '0';
    process.env.GEMINI_API_KEY = 'gemini-test-key-0001';
    delete process.env.GEMINI_FALLBACK_MODELS;
    process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
  });

  afterEach(() => {
    Date.now.mockRestore();
    process.env = { ...originalEnv };
  });

  describe('failover', () => {
    beforeEach(() => {
      process.env.GROQ_API_KEY = 'gsk_test_key_0000000000000001';
    });

    it('fails over to the next provider on 429 without retrying the first', async () => {
      mockPost.mockRejectedValueOnce(httpError(429, 'quota')).mockResolvedValueOnce(chatOk('from-groq'));

      await expect(ask()).resolves.toBe('from-groq');

      expect(mockPost).toHaveBeenCalledTimes(2);
      expect(urlOfCall(0)).toContain(GEMINI_URL);
      expect(urlOfCall(1)).toContain(GROQ_URL);
    });

    it.each([500, 503])('fails over on a %i', async (status) => {
      mockPost.mockRejectedValueOnce(httpError(status)).mockResolvedValueOnce(chatOk('from-groq'));

      await expect(ask()).resolves.toBe('from-groq');
      expect(mockPost).toHaveBeenCalledTimes(2);
    });

    it('sends Groq an OpenAI style request with the default model, bearer key and shared agent', async () => {
      mockPost.mockRejectedValueOnce(httpError(429)).mockResolvedValueOnce(chatOk());

      await askAi([
        { role: 'system', content: 'Return JSON' },
        { role: 'user', content: 'hello' },
      ]);

      const [url, body, config] = mockPost.mock.calls[1];
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(body).toEqual({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: 'Return JSON' },
          { role: 'user', content: 'hello' },
        ],
        response_format: { type: 'json_object' },
      });
      expect(config.headers.Authorization).toBe('Bearer gsk_test_key_0000000000000001');
      expect(config.httpsAgent.keepAlive).toBe(true);
      expect(config.httpsAgent.maxSockets).toBe(50);
    });

    it('uses the keep-alive agent for Gemini requests too', async () => {
      mockPost.mockResolvedValueOnce(geminiOk());

      await ask();

      expect(mockPost.mock.calls[0][2].httpsAgent.keepAlive).toBe(true);
    });

    it('does not fail over on a 400, since the request itself is the problem', async () => {
      mockPost.mockRejectedValueOnce(httpError(400, 'bad request'));

      await expect(ask()).rejects.toMatchObject({ message: 'AI service request failed.' });
      expect(mockPost).toHaveBeenCalledTimes(1);
    });

    it('fails over when a provider returns an empty answer', async () => {
      mockPost
        .mockResolvedValueOnce({ data: { candidates: [{ content: { parts: [] } }] } })
        .mockResolvedValueOnce(chatOk('from-groq'));

      await expect(ask()).resolves.toBe('from-groq');
    });

    it('retries the last provider in line and keeps the final upstream status', async () => {
      // Gemini: 1 attempt (a fallback exists). Groq is last: first try + 2 retries.
      mockPost.mockRejectedValue(httpError(429, 'quota'));

      await expect(ask()).rejects.toMatchObject({
        message: 'AI service request failed.',
        status: 429,
        upstreamMessage: 'quota',
      });
      expect(mockPost).toHaveBeenCalledTimes(4);
      expect(urlOfCall(0)).toContain(GEMINI_URL);
      expect(urlOfCall(3)).toContain(GROQ_URL);
    });

    it('treats an error reported inside an OpenRouter 200 body as a failure', async () => {
      delete process.env.GROQ_API_KEY;
      delete process.env.GEMINI_API_KEY;
      process.env.OPENROUTER_API_KEY = 'sk-or-v1-testkey000000000000001';
      mockPost
        .mockResolvedValueOnce({ data: { error: { code: 429, message: 'free tier limit' } } })
        .mockResolvedValueOnce(chatOk('retried-ok'));

      await expect(ask()).resolves.toBe('retried-ok');

      expect(mockPost).toHaveBeenCalledTimes(2);
      expect(urlOfCall(0)).toContain(OPENROUTER_URL);
      expect(mockPost.mock.calls[0][1].model).toBe('meta-llama/llama-3.3-70b-instruct:free');
    });

    it('honours GROQ_MODEL and OPENROUTER_MODEL overrides, and blank means default', async () => {
      process.env.GROQ_MODEL = 'llama-3.1-8b-instant';
      process.env.OPENROUTER_API_KEY = 'sk-or-v1-testkey000000000000001';
      process.env.OPENROUTER_MODEL = '   ';
      delete process.env.GEMINI_API_KEY;
      mockPost
        .mockRejectedValueOnce(httpError(429))
        .mockResolvedValueOnce(chatOk('ok'));

      await ask();

      expect(mockPost.mock.calls[0][1].model).toBe('llama-3.1-8b-instant');
      expect(mockPost.mock.calls[1][1].model).toBe('meta-llama/llama-3.3-70b-instruct:free');
    });

    it('never leaks a Groq or OpenRouter key through the error callers receive', async () => {
      const groqKey = process.env.GROQ_API_KEY;
      delete process.env.GEMINI_API_KEY;
      mockPost.mockRejectedValue(httpError(401, `Invalid API key ${groqKey}`));

      const error = await ask().catch((e) => e);

      expect(error.upstreamMessage).not.toContain(groqKey);
      expect(error.upstreamMessage).toContain('[redacted]');
      expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(groqKey);
    });
  });

  describe('rotation and cooldown', () => {
    beforeEach(() => {
      process.env.GROQ_API_KEY = 'gsk_test_key_0000000000000001';
    });

    it('rotates across healthy providers', async () => {
      mockPost.mockResolvedValueOnce(geminiOk()).mockResolvedValueOnce(chatOk()).mockResolvedValueOnce(geminiOk());

      await ask();
      await ask();
      await ask();

      expect(urlOfCall(0)).toContain(GEMINI_URL);
      expect(urlOfCall(1)).toContain(GROQ_URL);
      expect(urlOfCall(2)).toContain(GEMINI_URL);
    });

    it('skips a provider for 60s after a 429, then brings it back into rotation', async () => {
      const byUrl = (url) => (isGeminiUrl(url) ? geminiOk() : chatOk());
      mockPost.mockRejectedValueOnce(httpError(429)); // gemini, request 1
      mockPost.mockImplementation(async (url) => byUrl(url));

      await ask(); // gemini 429 -> groq
      expect(mockPost).toHaveBeenCalledTimes(2);
      expect(urlOfCall(1)).toContain(GROQ_URL);

      await ask(); // gemini is skipped
      clock += 58_000;
      await ask(); // still skipped, 58s in
      expect(mockPost).toHaveBeenCalledTimes(4);
      expect(urlOfCall(2)).toContain(GROQ_URL);
      expect(urlOfCall(3)).toContain(GROQ_URL);

      clock += 3_000; // 61s after the failure
      await ask();
      await ask();
      const afterCooldown = [urlOfCall(4), urlOfCall(5)];
      expect(afterCooldown.some(isGeminiUrl)).toBe(true);
      expect(afterCooldown.some((url) => url.includes(GROQ_URL))).toBe(true);
    });

    it('skips a provider for 60s after it times out', async () => {
      const timeout = Object.assign(new Error('timeout of 45000ms exceeded'), { code: 'ECONNABORTED' });
      mockPost.mockRejectedValueOnce(timeout); // gemini, request 1
      mockPost.mockImplementation(async (url) => (isGeminiUrl(url) ? geminiOk() : chatOk()));

      await ask(); // gemini times out -> groq
      await ask(); // gemini is skipped
      await ask(); // and again
      const urls = mockPost.mock.calls.map(([url]) => url);
      expect(urls).toHaveLength(4);
      expect(urls.slice(1).every((url) => url.includes(GROQ_URL))).toBe(true);

      clock += 61_000;
      await ask();
      await ask();
      const afterCooldown = [urlOfCall(4), urlOfCall(5)];
      expect(afterCooldown.some(isGeminiUrl)).toBe(true);
    });

    it('does not cool a provider down for a 400', async () => {
      const byUrl = (url) => (isGeminiUrl(url) ? geminiOk() : chatOk());
      mockPost.mockRejectedValueOnce(httpError(400)); // gemini, request 1
      mockPost.mockImplementation(async (url) => byUrl(url));

      await ask().catch(() => {});
      await ask();
      await ask();

      const urls = mockPost.mock.calls.map(([url]) => url);
      expect(urls[0]).toContain(GEMINI_URL);
      // Gemini is used again straight away: a 400 is not a provider outage
      expect(urls.slice(1).some(isGeminiUrl)).toBe(true);
    });

    it('still tries cooling providers as a last resort instead of failing at once', async () => {
      mockPost
        .mockRejectedValueOnce(httpError(429)) // gemini, request 1
        .mockRejectedValueOnce(httpError(500)) // groq,   request 1 (3 attempts, it is last)
        .mockRejectedValueOnce(httpError(500))
        .mockRejectedValueOnce(httpError(500));
      await expect(ask()).rejects.toMatchObject({ status: 502 });
      mockPost.mockReset();

      // Both are cooling down. The request is still attempted (ties keep pool order).
      mockPost.mockResolvedValueOnce(geminiOk('recovered'));
      await expect(ask()).resolves.toBe('recovered');
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(urlOfCall(0)).toContain(GEMINI_URL);
    });

    it('never skips a lone provider, even right after it returned 429', async () => {
      delete process.env.GROQ_API_KEY;
      mockPost
        .mockRejectedValueOnce(httpError(429))
        .mockRejectedValueOnce(httpError(429))
        .mockRejectedValueOnce(httpError(429))
        .mockResolvedValueOnce(geminiOk('later'));

      await expect(ask()).rejects.toMatchObject({ status: 429 });
      await expect(ask()).resolves.toBe('later');
    });

    it('keeps Gemini model fallbacks inside the Gemini provider before failing over', async () => {
      process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.1-flash-lite';
      mockPost
        .mockRejectedValueOnce(httpError(503)) // gemini primary model
        .mockRejectedValueOnce(httpError(503)) // gemini fallback model
        .mockResolvedValueOnce(chatOk('from-groq'));

      await expect(ask()).resolves.toBe('from-groq');

      expect(urlOfCall(0)).toContain('gemini-2.5-flash-lite:generateContent');
      expect(urlOfCall(1)).toContain('gemini-3.1-flash-lite:generateContent');
      expect(urlOfCall(2)).toContain(GROQ_URL);
    });
  });

  describe('observability', () => {
    it('keeps prompts, answers and keys out of the logs', async () => {
      process.env.GROQ_API_KEY = 'gsk_test_key_0000000000000001';
      const { default: logger } = await import('../config/logger.js');
      const sinks = ['info', 'warn', 'error', 'debug'].map((level) => jest.spyOn(logger, level));
      mockPost.mockRejectedValueOnce(httpError(429, 'quota')).mockResolvedValueOnce(chatOk('secret-answer'));

      await askAi([{ role: 'user', content: 'secret-prompt' }]);

      const logged = JSON.stringify(sinks.flatMap((sink) => sink.mock.calls));
      expect(logged).not.toContain('secret-prompt');
      expect(logged).not.toContain('secret-answer');
      expect(logged).not.toContain('gsk_test_key');
      expect(logged).not.toContain('gemini-test-key');
      sinks.forEach((sink) => sink.mockRestore());
    });
  });

  describe('askAi concurrency cap', () => {
    it('rejects immediately with 503 and Retry-After 5 when saturated', async () => {
      process.env.MAX_AI_CONCURRENT = '2';
      const first = deferred();
      const second = deferred();
      mockPost.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

      const inFlightA = ask();
      const inFlightB = ask();
      const rejected = await ask().catch((error) => error);

      expect(rejected).toMatchObject({
        message: 'AI service is busy. Please retry shortly.',
        status: 503,
        retryAfterSeconds: 5,
        headers: { 'Retry-After': '5' },
      });
      expect(mockPost).toHaveBeenCalledTimes(2); // the rejected one never reached the network

      first.resolve(geminiOk('a'));
      second.resolve(geminiOk('b'));
      await expect(Promise.all([inFlightA, inFlightB])).resolves.toEqual(['a', 'b']);
    });

    it('frees the slot when a request finishes or fails', async () => {
      process.env.MAX_AI_CONCURRENT = '1';
      mockPost.mockRejectedValueOnce(httpError(400)).mockResolvedValueOnce(geminiOk('after-failure'));

      await expect(ask()).rejects.toThrow('AI service request failed.');
      await expect(ask()).resolves.toBe('after-failure');
    });

    it('defaults to 25 concurrent requests', async () => {
      const pending = Array.from({ length: 25 }, () => deferred());
      pending.forEach((entry) => mockPost.mockReturnValueOnce(entry.promise));

      const inFlight = pending.map(() => ask());
      await expect(ask()).rejects.toMatchObject({ status: 503, retryAfterSeconds: 5 });

      pending.forEach((entry) => entry.resolve(geminiOk()));
      await Promise.all(inFlight);
    });

    it('falls back to the default when MAX_AI_CONCURRENT is not a positive number', async () => {
      process.env.MAX_AI_CONCURRENT = 'lots';
      mockPost.mockResolvedValue(geminiOk());

      await expect(ask()).resolves.toBe('gemini-ok');
    });

    it('does not count validation failures or an unconfigured service as busy', async () => {
      process.env.MAX_AI_CONCURRENT = '1';
      await expect(askAi([])).rejects.toThrow('Message array is empty.');
      await expect(askAi([{ role: 'system', content: 'only system' }])).rejects.toThrow('User message is required.');

      mockPost.mockResolvedValueOnce(geminiOk('fine'));
      await expect(ask()).resolves.toBe('fine');
    });
  });

  describe('transcribeAudio concurrency cap', () => {
    const audio = { buffer: Buffer.from('fake-audio'), mimeType: 'audio/webm;codecs=opus' };
    const transcriptResponse = (transcript) => geminiOk(JSON.stringify({ transcript }));

    it('transcribes through Gemini', async () => {
      mockPost.mockResolvedValueOnce(transcriptResponse(' hello there '));

      await expect(transcribeAudio(audio)).resolves.toBe('hello there');

      expect(urlOfCall(0)).toContain(GEMINI_URL);
      expect(mockPost.mock.calls[0][1].contents[0].parts[1].inlineData.mimeType).toBe('audio/webm');
    });

    it('rejects immediately with 503 and Retry-After 5 when saturated, default cap 5', async () => {
      const pending = Array.from({ length: 5 }, () => deferred());
      pending.forEach((entry) => mockPost.mockReturnValueOnce(entry.promise));

      const inFlight = pending.map(() => transcribeAudio(audio));
      const rejected = await transcribeAudio(audio).catch((error) => error);

      expect(rejected).toMatchObject({
        message: 'Transcription service is busy. Please retry shortly.',
        status: 503,
        retryAfterSeconds: 5,
        headers: { 'Retry-After': '5' },
      });
      expect(mockPost).toHaveBeenCalledTimes(5);

      pending.forEach((entry) => entry.resolve(transcriptResponse('ok')));
      await expect(Promise.all(inFlight)).resolves.toEqual(Array(5).fill('ok'));
    });

    it('honours MAX_TRANSCRIBE_CONCURRENT and releases the slot after a failure', async () => {
      process.env.MAX_TRANSCRIBE_CONCURRENT = '1';
      const first = deferred();
      mockPost.mockReturnValueOnce(first.promise);

      const inFlight = transcribeAudio(audio);
      await expect(transcribeAudio(audio)).rejects.toMatchObject({ status: 503, retryAfterSeconds: 5 });

      first.reject(httpError(400));
      await expect(inFlight).rejects.toThrow('AI service request failed.');

      mockPost.mockResolvedValueOnce(transcriptResponse('second'));
      await expect(transcribeAudio(audio)).resolves.toBe('second');
    });

    it('has its own budget, separate from askAi', async () => {
      process.env.MAX_AI_CONCURRENT = '1';
      process.env.MAX_TRANSCRIBE_CONCURRENT = '1';
      const chat = deferred();
      mockPost.mockReturnValueOnce(chat.promise).mockResolvedValueOnce(transcriptResponse('parallel'));

      const inFlightChat = ask();
      await expect(transcribeAudio(audio)).resolves.toBe('parallel');

      chat.resolve(geminiOk());
      await inFlightChat;
    });
  });
});

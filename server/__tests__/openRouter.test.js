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

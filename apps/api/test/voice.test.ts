import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createSarvamTranscriber, SARVAM_STT_URL, VoiceApiError } from '../src/voice.js';
import { createSarvamIntentExtractor, SARVAM_CHAT_URL } from '../src/intent.js';

describe('Sarvam Saaras adapter', () => {
  it('posts the upload with the documented model, mode, language and backend key', async () => {
    let calledUrl = '';
    let calledHeaders: HeadersInit | undefined;
    let calledBody: BodyInit | null | undefined;
    const fetchMock: typeof fetch = async (input, init) => {
      calledUrl = String(input);
      calledHeaders = init?.headers;
      calledBody = init?.body;
      return new Response(JSON.stringify({ transcript: 'రాము ఖాతాలో ఐదు వందలు', language_code: 'te-IN', request_id: 'test-request' }), { status: 200 });
    };
    const transcribe = createSarvamTranscriber('server-only-test-key', fetchMock, 'saaras:v4');
    const result = await transcribe({ buffer: Buffer.from('audio-bytes'), mimeType: 'audio/webm;codecs=opus', fileName: 'voice.webm' });

    expect(calledUrl).toBe(SARVAM_STT_URL);
    expect(new Headers(calledHeaders).get('api-subscription-key')).toBe('server-only-test-key');
    expect(calledBody).toBeInstanceOf(FormData);
    const form = calledBody as FormData;
    expect(form.get('model')).toBe('saaras:v4');
    expect(form.get('mode')).toBe('transcribe');
    expect(form.get('language_code')).toBe('te-IN');
    expect(result).toEqual({ transcript: 'రాము ఖాతాలో ఐదు వందలు', languageCode: 'te-IN' });
  });

  it('maps provider auth, overload, timeout and malformed response errors safely', async () => {
    const makeFetch = (status: number): typeof fetch => async () => new Response('{}', { status });
    await expect(createSarvamTranscriber('key', makeFetch(401))({ buffer: Buffer.from('x'), mimeType: 'audio/webm', fileName: 'voice.webm' }))
      .rejects.toMatchObject({ status: 503, code: 'voice_not_configured' });
    await expect(createSarvamTranscriber('key', makeFetch(429))({ buffer: Buffer.from('x'), mimeType: 'audio/webm', fileName: 'voice.webm' }))
      .rejects.toMatchObject({ status: 503, code: 'voice_busy' });
    await expect(createSarvamTranscriber('key', makeFetch(200))({ buffer: Buffer.from('x'), mimeType: 'audio/webm', fileName: 'voice.webm' }))
      .rejects.toMatchObject({ status: 502, code: 'voice_invalid_response' });
    const timeoutFetch: typeof fetch = async () => { throw new DOMException('Timed out', 'TimeoutError'); };
    await expect(createSarvamTranscriber('key', timeoutFetch)({ buffer: Buffer.from('x'), mimeType: 'audio/webm', fileName: 'voice.webm' }))
      .rejects.toMatchObject({ status: 504, code: 'voice_timeout' });
    const networkFetch: typeof fetch = async () => { throw new TypeError('network failure'); };
    await expect(createSarvamTranscriber('key', networkFetch)({ buffer: Buffer.from('x'), mimeType: 'audio/webm', fileName: 'voice.webm' }))
      .rejects.toMatchObject({ status: 502, code: 'voice_provider_unavailable' });
  });
});

describe('transcription endpoint', () => {
  it('validates an upload, returns transcript, and passes no data into accounting', async () => {
    const transcribeAudio = vi.fn(async () => ({ transcript: 'నమస్కారం', languageCode: 'te-IN' }));
    const app = createApp({ transcribeAudio });
    const response = await request(app).post('/api/voice/transcribe')
      .attach('audio', Buffer.from('audio bytes'), { filename: 'recording.webm', contentType: 'audio/webm;codecs=opus' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ transcript: 'నమస్కారం', languageCode: 'te-IN' });
    expect(transcribeAudio).toHaveBeenCalledOnce();
  });

  it('rejects missing, unsupported, and oversized audio', async () => {
    const app = createApp({ transcribeAudio: vi.fn(async () => ({ transcript: '', languageCode: 'te-IN' })) });
    const missing = await request(app).post('/api/voice/transcribe');
    const unsupported = await request(app).post('/api/voice/transcribe')
      .attach('audio', Buffer.from('not audio'), { filename: 'bad.bin', contentType: 'application/octet-stream' });
    const oversized = await request(app).post('/api/voice/transcribe')
      .attach('audio', Buffer.alloc(10 * 1024 * 1024 + 1), { filename: 'large.webm', contentType: 'audio/webm' });

    expect(missing.status).toBe(400);
    expect(unsupported.status).toBe(415);
    expect(oversized.status).toBe(413);
  });

  it('reports missing configuration without forwarding audio', async () => {
    const response = await request(createApp()).post('/api/voice/transcribe')
      .attach('audio', Buffer.from('audio'), { filename: 'recording.webm', contentType: 'audio/webm' });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('voice_not_configured');
  });
});

describe('Sarvam intent extraction', () => {
  const intent = { kind: 'sale', partyName: 'రాము', amountPaise: 50000, note: null, paymentMethod: 'credit', occurredAt: null, needsClarification: false, clarification: null };

  it('uses documented chat completions structured output and validates its proposal', async () => {
    let calledUrl = '';
    let requestBody: Record<string, unknown> = {};
    let calledHeaders: HeadersInit | undefined;
    const fetchMock: typeof fetch = async (input, init) => {
      calledUrl = String(input);
      calledHeaders = init?.headers;
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(intent) } }] }), { status: 200 });
    };
    const result = await createSarvamIntentExtractor('server-only-test-key', fetchMock, 'sarvam-105b-conversations')('రాముకు ఐదు వందల సరుకు ఇచ్చాను');
    expect(calledUrl).toBe(SARVAM_CHAT_URL);
    expect(new Headers(calledHeaders).get('api-subscription-key')).toBe('server-only-test-key');
    expect(requestBody.model).toBe('sarvam-105b-conversations');
    expect(requestBody.response_format).toMatchObject({ type: 'json_schema' });
    expect(result).toEqual(intent);
  });

  it('rejects malformed model output and maps timeout/provider errors safely', async () => {
    const malformed: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"kind":"sale"}' } }] }), { status: 200 });
    await expect(createSarvamIntentExtractor('key', malformed)('అమ్మకం')).rejects.toMatchObject({ status: 502, code: 'intent_schema_mismatch' });
    const invalidJson: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '{bad json' } }] }), { status: 200 });
    await expect(createSarvamIntentExtractor('key', invalidJson)('అమ్మకం')).rejects.toMatchObject({ status: 502, code: 'intent_invalid_json' });
    const timedOut: typeof fetch = async () => { throw new DOMException('Timed out', 'TimeoutError'); };
    await expect(createSarvamIntentExtractor('key', timedOut)('అమ్మకం')).rejects.toMatchObject({ status: 504, code: 'intent_timeout' });
  });

  it('accepts ISO date-only and timezone-offset dates, then normalizes them for the review UI', async () => {
    const withDate = (occurredAt: string): typeof fetch => async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ ...intent, occurredAt }) } }],
    }), { status: 200 });
    const dateOnly = await createSarvamIntentExtractor('key', withDate('2026-12-28'))('రమేష్ కు 300 రూపాయల సరుకు');
    const offsetDateTime = await createSarvamIntentExtractor('key', withDate('2026-12-28T18:30:00+05:30'))('రమేష్ కు 300 రూపాయల సరుకు');
    expect(dateOnly.occurredAt).toBe('2026-12-28T00:00:00.000Z');
    expect(offsetDateTime.occurredAt).toBe('2026-12-28T13:00:00.000Z');
  });
});

describe('intent endpoint', () => {
  it('validates transcript input and returns only a proposal without touching accounting', async () => {
    const extractIntent = vi.fn(async () => ({ kind: 'sale' as const, partyName: 'రాము', amountPaise: 50000, note: null, paymentMethod: 'credit' as const, occurredAt: null, needsClarification: false, clarification: null }));
    const response = await request(createApp({ extractIntent })).post('/api/voice/intent').send({ transcript: 'రాముకు ఐదు వందల సరుకు ఇచ్చాను' });
    expect(response.status).toBe(200);
    expect(response.body.intent).toEqual(await extractIntent.mock.results[0]?.value);
    expect(extractIntent).toHaveBeenCalledOnce();
  });

  it('rejects invalid input and reports missing provider configuration', async () => {
    const app = createApp();
    expect((await request(app).post('/api/voice/intent').send({ transcript: '   ' })).status).toBe(400);
    const missingConfig = await request(app).post('/api/voice/intent').send({ transcript: 'నమస్కారం' });
    expect(missingConfig.status).toBe(503);
    expect(missingConfig.body.code).toBe('intent_not_configured');
  });
});

import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createSarvamSpeechSynthesizer, SARVAM_TTS_URL } from '../src/tts.js';

describe('Sarvam Bulbul speech adapter', () => {
  it('requests Telugu WAV with the configured model, speaker and backend key', async () => {
    let calledUrl = '';
    let calledHeaders: HeadersInit | undefined;
    let requestBody: Record<string, unknown> = {};
    const audio = Buffer.from('RIFF-wav-fixture');
    const fetchMock: typeof fetch = async (input, init) => {
      calledUrl = String(input);
      calledHeaders = init?.headers;
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ audios: [audio.toString('base64')], request_id: 'fixture' }), { status: 200 });
    };

    const result = await createSarvamSpeechSynthesizer('server-only-test-key', 'kavitha_te_conversation', fetchMock)({
      text: 'రమేష్ గారికి 500 రూపాయల బాకీ నమోదు చేశాను.', languageCode: 'te-IN',
    });

    expect(calledUrl).toBe(SARVAM_TTS_URL);
    expect(new Headers(calledHeaders).get('api-subscription-key')).toBe('server-only-test-key');
    expect(requestBody).toEqual({
      text: 'రమేష్ గారికి 500 రూపాయల బాకీ నమోదు చేశాను.', language_code: 'te-IN',
      model: 'bulbul:v4-flash', speaker: 'kavitha_te_conversation', output_audio_codec: 'wav',
    });
    expect(result).toEqual({ audio, contentType: 'audio/wav' });
  });

  it('maps missing credentials, invalid speaker, rate limit, timeout and provider failures safely', async () => {
    const audioRequest = { text: 'నమోదు చేశాను', languageCode: 'te-IN' as const };
    await expect(createSarvamSpeechSynthesizer('', 'kavitha_te_conversation')(audioRequest))
      .rejects.toMatchObject({ status: 503, code: 'tts_not_configured' });
    const statusFetch = (status: number, payload = '{}'): typeof fetch => async () => new Response(payload, { status });
    await expect(createSarvamSpeechSynthesizer('key', 'bad-speaker', statusFetch(400, '{"error":{"message":"Speaker was not found"}}'))(audioRequest))
      .rejects.toMatchObject({ status: 503, code: 'tts_invalid_speaker' });
    await expect(createSarvamSpeechSynthesizer('key', 'speaker', statusFetch(429))(audioRequest))
      .rejects.toMatchObject({ status: 503, code: 'tts_busy' });
    const timeoutFetch: typeof fetch = async () => { throw new DOMException('Timed out', 'TimeoutError'); };
    await expect(createSarvamSpeechSynthesizer('key', 'speaker', timeoutFetch)(audioRequest))
      .rejects.toMatchObject({ status: 504, code: 'tts_timeout' });
    await expect(createSarvamSpeechSynthesizer('key', 'speaker', statusFetch(502))(audioRequest))
      .rejects.toMatchObject({ status: 502, code: 'tts_provider_error' });
  });
});

describe('speech endpoint', () => {
  it('rejects empty, oversized and unsupported-language requests before provider access', async () => {
    const synthesizeSpeech = vi.fn(async () => ({ audio: Buffer.from('wav'), contentType: 'audio/wav' as const }));
    const app = createApp({ synthesizeSpeech });
    expect((await request(app).post('/api/voice/speak').send({ text: ' ' })).status).toBe(400);
    expect((await request(app).post('/api/voice/speak').send({ text: 'న'.repeat(2501) })).status).toBe(400);
    expect((await request(app).post('/api/voice/speak').send({ text: 'Hello', languageCode: 'xx-XX' })).status).toBe(400);
    expect(synthesizeSpeech).not.toHaveBeenCalled();
  });

  it('returns playable WAV bytes with no-store headers', async () => {
    const synthesizeSpeech = vi.fn(async () => ({ audio: Buffer.from('RIFF-wav-fixture'), contentType: 'audio/wav' as const }));
    const response = await request(createApp({ synthesizeSpeech })).post('/api/voice/speak').send({ text: 'నమోదు చేశాను' });
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('audio/wav');
    expect(response.headers['cache-control']).toContain('no-store');
    expect(response.body).toEqual(Buffer.from('RIFF-wav-fixture'));
    expect(synthesizeSpeech).toHaveBeenCalledWith({ text: 'నమోదు చేశాను', languageCode: 'te-IN' });
  });

  it('returns a safe configuration error when speech output has no server key', async () => {
    const response = await request(createApp()).post('/api/voice/speak').send({ text: 'నమోదు చేశాను' });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('tts_not_configured');
  });
});

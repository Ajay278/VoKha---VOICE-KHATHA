import { z } from 'zod';
import { VoiceApiError } from './voice.js';

export const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
export const TTS_TEXT_LIMIT = 2500;
export const supportedTtsLanguageCodes = ['te-IN', 'en-IN', 'hi-IN', 'bn-IN', 'ta-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'pa-IN', 'od-IN'] as const;

export const speakRequestSchema = z.object({
  text: z.string().trim().min(1).max(TTS_TEXT_LIMIT),
  languageCode: z.enum(supportedTtsLanguageCodes).default('te-IN'),
}).strict();
export type SpeakRequest = z.infer<typeof speakRequestSchema>;

export type SynthesizedSpeech = { audio: Buffer; contentType: 'audio/wav' };
export type SynthesizeSpeech = (request: SpeakRequest) => Promise<SynthesizedSpeech>;

const sarvamTtsResponseSchema = z.object({
  request_id: z.string().optional(),
  audios: z.array(z.string().min(1)).min(1),
});

export function createSarvamSpeechSynthesizer(
  apiKey: string,
  speaker: string,
  fetchImpl: typeof fetch = fetch,
  model = 'bulbul:v4-flash',
): SynthesizeSpeech {
  return async ({ text, languageCode }) => {
    if (!apiKey.trim()) throw new VoiceApiError(503, 'tts_not_configured', 'Speech output is not configured.');
    if (!speaker.trim()) throw new VoiceApiError(503, 'tts_invalid_speaker', 'Speech output is not configured correctly.');

    let response: Response;
    try {
      response = await fetchImpl(SARVAM_TTS_URL, {
        method: 'POST',
        headers: { 'api-subscription-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ text, language_code: languageCode, model, speaker, output_audio_codec: 'wav' }),
        signal: AbortSignal.timeout(35_000),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new VoiceApiError(504, 'tts_timeout', 'Speech generation timed out.');
      }
      throw new VoiceApiError(502, 'tts_provider_unavailable', 'Could not reach the speech service.');
    }

    if (!response.ok) {
      if (response.status === 429) throw new VoiceApiError(503, 'tts_busy', 'Speech service is busy. Please try again shortly.');
      if (response.status === 401 || response.status === 403) throw new VoiceApiError(503, 'tts_not_configured', 'Speech output is not configured correctly.');
      if (response.status === 400) {
        const providerMessage = await response.text().catch(() => '');
        if (/speaker/i.test(providerMessage)) throw new VoiceApiError(503, 'tts_invalid_speaker', 'The configured Telugu voice is not accepted by Sarvam.');
        throw new VoiceApiError(502, 'tts_provider_error', 'The speech service rejected the request.');
      }
      throw new VoiceApiError(502, 'tts_provider_error', 'The speech service could not generate audio.');
    }

    let payload: unknown;
    try { payload = await response.json(); }
    catch { throw new VoiceApiError(502, 'tts_invalid_response', 'The speech service returned an invalid response.'); }
    const parsed = sarvamTtsResponseSchema.safeParse(payload);
    if (!parsed.success) throw new VoiceApiError(502, 'tts_invalid_response', 'The speech service returned an invalid response.');

    const audio = Buffer.from(parsed.data.audios[0] ?? '', 'base64');
    if (!audio.length) throw new VoiceApiError(502, 'tts_invalid_response', 'The speech service returned empty audio.');
    return { audio, contentType: 'audio/wav' };
  };
}

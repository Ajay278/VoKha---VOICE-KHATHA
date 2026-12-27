import { z } from 'zod';

// Vercel's default 4.5 MiB request cap includes multipart framing; leave headroom.
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
export const SARVAM_STT_URL = 'https://api.sarvam.ai/speech-to-text';

export const acceptedAudioMimeTypes = [
  'audio/webm', 'audio/ogg', 'audio/mp4', 'video/mp4', 'audio/mpeg', 'audio/mp3',
  'audio/wav', 'audio/x-wav', 'audio/flac', 'audio/aac', 'audio/aiff', 'audio/amr', 'audio/wma',
] as const;

const acceptedAudioMimeTypeSchema = z.enum(acceptedAudioMimeTypes);

export const transcriptResponseSchema = z.object({
  transcript: z.string().max(10_000),
  languageCode: z.string().nullable().optional(),
});
export type TranscriptResponse = z.infer<typeof transcriptResponseSchema>;

const sarvamResponseSchema = z.object({
  request_id: z.string().optional(),
  transcript: z.string().max(10_000),
  language_code: z.string().nullable().optional(),
});

export type AudioForTranscription = {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
};

export type TranscribeAudio = (audio: AudioForTranscription) => Promise<TranscriptResponse>;

export class VoiceApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'VoiceApiError';
  }
}

export function normalizeAudioMimeType(mimeType: string): string {
  return mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

export function isAcceptedAudioMimeType(mimeType: string): boolean {
  return acceptedAudioMimeTypeSchema.safeParse(normalizeAudioMimeType(mimeType)).success;
}

export function createSarvamTranscriber(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  model = 'saaras:v4',
): TranscribeAudio {
  return async (audio) => {
    if (!apiKey.trim()) throw new VoiceApiError(503, 'voice_not_configured', 'Voice transcription is not configured.');

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio.buffer)], { type: normalizeAudioMimeType(audio.mimeType) }), audio.fileName);
    form.append('model', model);
    form.append('mode', 'transcribe');
    form.append('language_code', 'te-IN');

    let response: Response;
    try {
      response = await fetchImpl(SARVAM_STT_URL, {
        method: 'POST',
        headers: { 'api-subscription-key': apiKey },
        body: form,
        signal: AbortSignal.timeout(35_000),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new VoiceApiError(504, 'voice_timeout', 'Voice transcription timed out. Please try a shorter recording.');
      }
      throw new VoiceApiError(502, 'voice_provider_unavailable', 'Could not reach the transcription service.');
    }

    if (!response.ok) {
      if (response.status === 429) throw new VoiceApiError(503, 'voice_busy', 'The transcription service is busy. Please try again shortly.');
      if (response.status === 401 || response.status === 403) throw new VoiceApiError(503, 'voice_not_configured', 'Voice transcription is not configured correctly.');
      throw new VoiceApiError(502, 'voice_provider_error', 'The transcription service could not process this recording.');
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new VoiceApiError(502, 'voice_invalid_response', 'The transcription service returned an invalid response.');
    }
    const parsed = sarvamResponseSchema.safeParse(payload);
    if (!parsed.success) throw new VoiceApiError(502, 'voice_invalid_response', 'The transcription service returned an invalid response.');

    return transcriptResponseSchema.parse({
      transcript: parsed.data.transcript,
      languageCode: parsed.data.language_code,
    });
  };
}

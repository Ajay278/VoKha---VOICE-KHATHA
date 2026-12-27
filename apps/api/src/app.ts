import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import multer, { type FileFilterCallback } from 'multer';
import { z } from 'zod';
import { MAX_AUDIO_BYTES, VoiceApiError, acceptedAudioMimeTypes, isAcceptedAudioMimeType, type TranscribeAudio } from './voice.js';
import { intentRequestSchema, type ExtractIntent } from './intent.js';
import { speakRequestSchema, type SynthesizeSpeech } from './tts.js';
import { businessQueryRequestSchema, type BusinessQueryIntent } from '@voice-khata/domain/queries';

type ExtractBusinessQuery = (transcript: string) => Promise<BusinessQueryIntent>;

type AppOptions = {
  webOrigin?: string;
  transcribeAudio?: TranscribeAudio;
  extractIntent?: ExtractIntent;
  synthesizeSpeech?: SynthesizeSpeech;
  extractBusinessQuery?: ExtractBusinessQuery;
};

const uploadMetadataSchema = z.object({
  mimetype: z.enum(acceptedAudioMimeTypes),
  size: z.number().int().positive().max(MAX_AUDIO_BYTES),
  originalname: z.string().min(1).max(255),
});

export function createApp(options: AppOptions = {}) {
  const app = express();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_AUDIO_BYTES, files: 1, fields: 0, fieldNameSize: 32 },
    fileFilter: (_request, file, callback: FileFilterCallback) => {
      if (!isAcceptedAudioMimeType(file.mimetype)) {
        callback(new VoiceApiError(415, 'unsupported_audio_format', 'Use WebM, MP4, OGG, WAV, MP3, AAC, FLAC, AIFF, AMR, or WMA audio.'));
        return;
      }
      callback(null, true);
    },
  });

  app.use(cors({ origin: options.webOrigin ?? process.env.WEB_ORIGIN ?? 'http://localhost:5173' }));
  app.use('/api', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store, max-age=0');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));

  app.post('/api/voice/transcribe', (request, response, next) => {
    upload.single('audio')(request, response, next);
  }, async (request, response) => {
    if (!request.file) {
      response.status(400).json({ code: 'audio_required', message: 'Record audio before requesting a transcription.' });
      return;
    }
    const metadata = uploadMetadataSchema.safeParse({
      mimetype: request.file.mimetype.split(';', 1)[0]?.toLowerCase(),
      size: request.file.size,
      originalname: request.file.originalname,
    });
    if (!metadata.success) {
      response.status(400).json({ code: 'invalid_audio_upload', message: 'The audio upload is empty or invalid.' });
      return;
    }
    if (!options.transcribeAudio) {
      response.status(503).json({ code: 'voice_not_configured', message: 'Voice transcription is not configured.' });
      return;
    }

    try {
      const result = await options.transcribeAudio({
        buffer: request.file.buffer,
        mimeType: request.file.mimetype,
        fileName: request.file.originalname,
      });
      response.json(result);
    } catch (error) {
      if (error instanceof VoiceApiError) {
        response.status(error.status).json({ code: error.code, message: error.message });
        return;
      }
      response.status(502).json({ code: 'voice_provider_error', message: 'The transcription service could not process this recording.' });
    }
  });

  app.post('/api/voice/intent', async (request, response) => {
    const parsed = intentRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ code: 'invalid_intent_request', message: 'Provide a non-empty transcript of at most 10,000 characters.' });
      return;
    }
    if (!options.extractIntent) {
      response.status(503).json({ code: 'intent_not_configured', message: 'Intent extraction is not configured.' });
      return;
    }
    try {
      response.json({ intent: await options.extractIntent(parsed.data.transcript) });
    } catch (error) {
      if (error instanceof VoiceApiError) {
        response.status(error.status).json({ code: error.code, message: error.message });
        return;
      }
      response.status(502).json({ code: 'intent_provider_error', message: 'The intent service could not process this transcript.' });
    }
  });

  app.post('/api/voice/speak', async (request, response) => {
    const parsed = speakRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ code: 'invalid_tts_request', message: 'Provide text from 1 to 2,500 characters and a supported language code.' });
      return;
    }
    if (!options.synthesizeSpeech) {
      response.status(503).json({ code: 'tts_not_configured', message: 'Speech output is not configured.' });
      return;
    }
    try {
      const result = await options.synthesizeSpeech(parsed.data);
      response.setHeader('Content-Type', result.contentType);
      response.setHeader('Content-Length', String(result.audio.length));
      response.setHeader('Cache-Control', 'no-store, max-age=0');
      response.send(result.audio);
    } catch (error) {
      if (error instanceof VoiceApiError) {
        response.status(error.status).json({ code: error.code, message: error.message });
        return;
      }
      response.status(502).json({ code: 'tts_provider_error', message: 'The speech service could not generate audio.' });
    }
  });

  app.post('/api/voice/query-intent', async (request, response) => {
    const parsed = businessQueryRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ code: 'invalid_query_request', message: 'Provide a non-empty question of at most 10,000 characters.' });
      return;
    }
    if (!options.extractBusinessQuery) {
      response.status(503).json({ code: 'query_intent_not_configured', message: 'Business queries are not configured.' });
      return;
    }
    try {
      response.json({ intent: await options.extractBusinessQuery(parsed.data.transcript) });
    } catch (error) {
      if (error instanceof VoiceApiError) {
        response.status(error.status).json({ code: error.code, message: error.message });
        return;
      }
      response.status(502).json({ code: 'query_intent_provider_error', message: 'The question service could not process this query.' });
    }
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    if (error instanceof VoiceApiError) {
      response.status(error.status).json({ code: error.code, message: error.message });
      return;
    }
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      response.status(tooLarge ? 413 : 400).json({
        code: tooLarge ? 'audio_too_large' : 'invalid_audio_upload',
        message: tooLarge ? 'Audio must be 4 MiB or smaller.' : 'The audio upload is invalid.',
      });
      return;
    }
    response.status(400).json({ code: 'invalid_audio_upload', message: 'The audio upload is invalid.' });
  };
  app.use(errorHandler);

  return app;
}

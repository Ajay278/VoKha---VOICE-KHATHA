import { createApp } from './app.js';
import { createSarvamIntentExtractor } from './intent.js';
import { createSarvamTranscriber } from './voice.js';

const apiKey = process.env.SARVAM_API_KEY;

// Vercel invokes the Express app as a Node.js function. Do not call app.listen here.
const app = createApp({
  transcribeAudio: apiKey
    ? createSarvamTranscriber(apiKey, fetch, process.env.SARVAM_STT_MODEL ?? 'saaras:v4')
    : undefined,
  extractIntent: apiKey
    ? createSarvamIntentExtractor(apiKey, fetch, process.env.SARVAM_LLM_MODEL ?? 'sarvam-105b-conversations')
    : undefined,
});

export default app;

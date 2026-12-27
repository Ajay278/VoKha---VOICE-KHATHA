import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createSarvamTranscriber } from './voice.js';
import { createSarvamIntentExtractor } from './intent.js';
import { createSarvamSpeechSynthesizer } from './tts.js';
import { createSarvamBusinessQueryClassifier } from './queryIntent.js';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') });

const apiKey = process.env.SARVAM_API_KEY;
const app = createApp({
  transcribeAudio: apiKey ? createSarvamTranscriber(apiKey, fetch, process.env.SARVAM_STT_MODEL ?? 'saaras:v4') : undefined,
  extractIntent: apiKey ? createSarvamIntentExtractor(apiKey, fetch, process.env.SARVAM_LLM_MODEL ?? 'sarvam-105b-conversations') : undefined,
  synthesizeSpeech: apiKey ? createSarvamSpeechSynthesizer(
    apiKey,
    process.env.SARVAM_TTS_SPEAKER ?? 'kavitha_te_conversation',
    fetch,
    process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash',
  ) : undefined,
  extractBusinessQuery: apiKey ? createSarvamBusinessQueryClassifier(apiKey, fetch, process.env.SARVAM_LLM_MODEL ?? 'sarvam-105b-conversations') : undefined,
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`VOICE KHATA API listening on port ${port}`);
});

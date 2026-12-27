# VOICE KHATA

Mobile-first Telugu-first local accounting PWA for kirana shops. Voice instructions are transcribed and converted into a proposal, reviewed and edited by the shopkeeper, then saved to IndexedDB only after explicit confirmation.

Built for the Sarvam AI year-end hackathon.

## Requirements

- Node.js 22 or newer
- npm
- A Sarvam API key for live transcription and intent extraction (automated tests use mocked provider responses)

## Local development

1. Copy `apps/api/.env.example` to `apps/api/.env` and set `SARVAM_API_KEY` to a server-side key. Do not put the key in a `VITE_*` variable or commit `.env`.
2. Start the API in one terminal: `npm run dev:api`.
3. Start Vite in another terminal: `npm run dev`.
4. Open the Vite URL, normally `http://localhost:5173/`. Microphone access requires a secure context; localhost is allowed by modern browsers. Grant microphone permission when the browser asks.

Vite proxies `/api` calls to the Express server at `http://127.0.0.1:3001`. Manual accounting still uses IndexedDB directly and works without the API, internet, or Sarvam credentials.

## Voice transaction workflow (Phases 2A–2C)

- The browser records at most 25 seconds with `MediaRecorder` and prefers WebM/Opus, then MP4, then OGG/Opus when supported.
- The frontend posts one audio file to `POST /api/voice/transcribe`.
- Express accepts Sarvam-supported audio MIME types in memory, with a 4 MiB audio-file limit. Audio is not written to disk or IndexedDB. The 25-second recording cap remains; clips exceeding 4 MiB ask the user to record a shorter clip.
- The backend calls Sarvam Saaras v4 with Telugu (`te-IN`) transcription and returns the transcript.
- The frontend displays the Telugu transcript. The user can separately request an intent proposal from that transcript.
- Express calls Sarvam Chat Completions v2 using `sarvam-105b-conversations` and strict JSON-schema output. Zod validates the model response before it reaches the browser.
- The proposal includes transaction kind, extracted party name, amount in integer paise, note, payment method, date, and clarification status. No local party records or IDs are sent to Sarvam.
- The frontend matches the proposed customer/supplier name against local IndexedDB parties. Similar or missing matches require a user choice; a party is never created automatically.
- The shopkeeper can edit type, party, amount, description, payment method, and date. Cancel leaves ledger entries unchanged.
- Confirm writes one validated Dexie entry. A stable proposal ID is also the entry ID, so retries cannot create a second entry from the same reviewed transcript.
- Customer sales/receipts and supplier purchases/payments use the existing balance semantics. Cash sales and expenses are party-independent entries; they do not change customer or supplier balances. Expenses are not treated as sales.
- Manual accounting remains available offline. Voice transcription and intent extraction need internet access.
- Without `SARVAM_API_KEY`, provider endpoints return safe configuration errors; manual ledger use remains available.

## Vercel deployment preparation

- The repository root is the Vercel project root. `vercel.json` builds the npm workspaces and serves `apps/web/dist`; `/api/*` is handled by the root Node.js serverless catch-all, which exports the existing Express app without calling `listen()`.
- Configure `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, and `SARVAM_LLM_MODEL` in Vercel Project Settings → Environment Variables. The model variables default to `saaras:v4` and `sarvam-105b-conversations`. Never create a `VITE_*` secret variable.
- Vercel's default function request body limit is 4.5 MiB including multipart framing. The upload cap is 4 MiB to remain under that limit without depending on a plan-specific beta feature.
- The service worker bypasses `/api/*`; API responses carry `Cache-Control: no-store`. Static app assets remain cacheable for offline use.
- Accounting records stay in the user's browser IndexedDB. They do not synchronize to Vercel or across devices. Voice processing requires internet access; manual accounting remains available offline.
- First deployment and Vercel production verification still require project/account authorization and environment variables in Vercel. Do not put the API key in GitHub or source files.

## Checks

- `npm test` — domain and backend adapter/endpoint tests.
- `npm run build` — strict TypeScript builds and the Vite production build.
- `npm run test:e2e` — mobile browser workflows, including local accounting, recording UI, and offline reload checks.

Install the Playwright Chromium binary once with `npx playwright install chromium` before the first browser test run.

Live Sarvam calls require a valid key and are not part of automated tests. Provider behavior is mocked in the automated tests. See `IMPLEMENTATION_CHECKLIST.md` for verified results and remaining limitations.

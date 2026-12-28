# VOICE KHATA

**Telugu-first, local-first accounting for kirana and small retail shops.**

[GitHub repository](https://github.com/Ajay278/VoKha---VOICE-KHATHA) · [Production application](https://voice-khata-jade.vercel.app)

## 1. Project overview

VOICE KHATA is a mobile-first Progressive Web App (PWA) for recording shop accounts and asking questions about the shop's locally stored ledger. Shopkeepers can work with the ledger manually or use Telugu voice to create a transaction proposal for review. The app does not save a voice proposal until the user edits or reviews it and explicitly confirms it.

## 2. Problem statement

Small shops often track customer credit, supplier dues, receipts, purchases, and expenses in notebooks or spreadsheets. Those records take time to update and are difficult to query quickly, especially for shopkeepers who prefer speaking Telugu to typing.

## 3. Solution

VOICE KHATA combines a Telugu-first interface and voice-assisted workflows with a local ledger. Sarvam services transcribe and classify voice input on the server. The browser validates the returned proposal and performs accounting calculations and persistence locally through the existing domain and Dexie layers.

## 4. Target users

- Kirana shopkeepers and small retailers who maintain customer or supplier accounts.
- Telugu-speaking users who prefer to speak or type in Telugu or Telugu-English (Tenglish).
- Shopkeepers who need routine ledger entry and lookup on a phone, including when internet access is unavailable for manual accounting.

## 5. Key features

- Local customer and supplier records, ledgers, and transaction history.
- Integer-paise amounts and reversal-based corrections that preserve history.
- Manual accounting that works offline after the app has loaded and its assets are cached.
- Microphone recording and Telugu transcription through Sarvam Saaras v4.
- Sarvam language-model proposals for transactions and business query classification.
- Editable transaction review with explicit confirmation before a voice-generated ledger write.
- Local business queries for balances, sales, expenses, payments, debtors, and cash sales.
- Telugu voice responses through Sarvam Bulbul v4 Flash, with text fallback and mute/replay controls.

## 6. Product workflow

### Voice transaction

1. The user records a short phrase in the browser.
2. The browser sends the audio to the Express API, which calls Saaras v4 and returns a transcript.
3. The user requests intent extraction. The API returns a validated proposal from the Sarvam language model.
4. The browser matches any proposed party against local Dexie records and presents an editable review.
5. The user confirms. Only then does the browser write the entry through the existing accounting domain and Dexie repository.
6. The app builds a Telugu confirmation from the saved local entry and may request Bulbul speech.

### Business query

1. The user types a question or records and transcribes one.
2. The API asks the Sarvam model for a query classification only.
3. The browser resolves that classification against its local parties and ledger entries.
4. The browser displays a deterministic Telugu answer and can request Bulbul speech. Query processing never mutates accounting records.

## 7. Screenshots

No screenshot files are currently committed in this repository. The application screenshots shared during development are not available here as repository assets, so this section does not include invented or placeholder images. Add exported captures under `docs/screenshots/` when they are available.

## 8. Technology stack

| Area | Technology |
| --- | --- |
| Web app | React, TypeScript, Vite |
| PWA | Web app manifest and service worker |
| Local accounting database | Dexie.js over browser IndexedDB |
| API | Node.js, Express, TypeScript |
| Validation | Zod |
| Speech-to-text | Sarvam Saaras v4 (`saaras:v4`) |
| Intent extraction and query classification | Sarvam Chat Completions v2, default model `sarvam-105b-conversations` |
| Telugu speech output | Sarvam Bulbul v4 Flash (`bulbul:v4-flash`) |
| Tests | Vitest, Supertest, Playwright, React Testing Library |
| Hosting | Vercel static frontend and serverless Node.js API functions |

## 9. Architecture

```mermaid
flowchart LR
  User[Shopkeeper] --> Web[React PWA]
  Web --> Local[(IndexedDB via Dexie)]
  Web -->|HTTPS /api requests| Vercel[Vercel serverless API]
  Vercel --> Express[Express and Zod]
  Express -->|Audio transcription| Saaras[Sarvam Saaras v4]
  Express -->|Intent and query classification| LLM[Sarvam language model]
  Express -->|Telugu speech| Bulbul[Sarvam Bulbul v4 Flash]
  Web -->|Validated query intent| Domain[Local accounting and query domain]
  Local --> Domain
  Domain -->|Explicitly confirmed transaction only| Local
```

Sarvam receives audio or text required for the requested voice operation. The backend does not send customer records, party IDs, ledger entries, or balances to the model. The browser remains the source of truth for accounting data.

## 10. Sarvam integrations

All provider requests are made by the backend. `SARVAM_API_KEY` must never be included in frontend code or a `VITE_*` variable.

| Capability | Integration | Configuration |
| --- | --- | --- |
| Speech-to-text | Saaras v4 transcription (`saaras:v4`, Telugu `te-IN`) | `SARVAM_STT_MODEL` |
| Transaction intent and business query classification | Sarvam Chat Completions v2 (`sarvam-105b-conversations` by default) | `SARVAM_LLM_MODEL` |
| Telugu speech output | Bulbul v4 Flash (`bulbul:v4-flash`) and configured Telugu speaker | `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` |

Provider responses are validated before use. Automated provider tests use mocks; they do not establish that a live Sarvam request succeeded. See [Known limitations](#19-known-limitations) for current live-test status.

## 11. Local-first and offline architecture

Dexie and IndexedDB in the user's browser are the accounting source of truth. Customer, supplier, and ledger data are not stored in a cloud database, sent to Vercel, or synchronized between devices. Manual accounting can work offline when the PWA and its static assets have already loaded and are cached. Browser storage can be cleared or evicted, so this is not a cloud backup.

Sarvam voice processing requires internet access: audio transcription, model-based intent extraction, business query classification, and Bulbul speech are unavailable offline. A failed provider call does not block manual local accounting. API responses are not cached by the service worker.

## 12. Installation

Requirements: Node.js 22 or newer and npm.

```bash
git clone https://github.com/Ajay278/VoKha---VOICE-KHATHA.git
cd VoKha---VOICE-KHATHA
npm install
```

## 13. Environment variable setup

Create the backend environment file from the example:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
```

Set a valid Sarvam key in `apps/api/.env`:

```dotenv
PORT=3001
WEB_ORIGIN=http://localhost:5173
SARVAM_API_KEY=your_sarvam_api_key
SARVAM_STT_MODEL=saaras:v4
SARVAM_LLM_MODEL=sarvam-105b-conversations
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_TTS_SPEAKER=kavitha_te_conversation
```

Keep the real key private and keep `.env` files out of source control. The example key above is a placeholder, not a working credential. The Vercel deployment needs the same provider variables configured in the project's server environment; do not use `VITE_*` names for secrets.

## 14. Local development

Start the API and frontend in separate terminals from the repository root:

```bash
npm run dev:api
```

```bash
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to the local Express server at `http://127.0.0.1:3001`. Microphone capture requires browser permission; localhost is treated as a secure context by modern browsers. Manual ledger features do not require the API key.

## 15. Testing instructions

```bash
npm run typecheck
npm test
npm run build
```

Run Playwright browser tests with Chromium installed:

```bash
npx playwright install chromium
npm run test:e2e
```

Automated tests mock Sarvam provider responses. They validate application behavior but do not count as real-provider tests. `npm audit` checks the dependency tree:

```bash
npm audit
```

Check [IMPLEMENTATION_CHECKLIST.md](IMPLEMENTATION_CHECKLIST.md) for the most recently recorded results and any unrun checks.

**Verification snapshot (2026-12-28):** TypeScript checks passed, all 35 unit/integration tests passed, the production build passed, and `npm audit` reported 0 vulnerabilities. Playwright's 17 browser cases could not start because its Chromium executable is missing; the requested browser installation was declined. A production smoke check returned Bulbul WAV audio (HTTP 200) and Saaras correctly transcribed a synthetic Telugu phrase (HTTP 200). The currently deployed business-query endpoint returned `query_intent_invalid_json` (HTTP 502). The local classifier now requests JSON mode and passes the automated tests, but this query fix has not been deployed or live-verified. No successful live business-query or deployed local-ledger test is claimed.

## 16. Vercel deployment

The repository is configured for a Vercel project rooted at the repository root. `vercel.json` builds the npm workspaces and publishes `apps/web/dist`; the `api/` functions expose the existing Express handlers as serverless endpoints.

1. Import [the GitHub repository](https://github.com/Ajay278/VoKha---VOICE-KHATHA) into Vercel and keep the project root at the repository root.
2. Add `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_LLM_MODEL`, `SARVAM_TTS_MODEL`, and `SARVAM_TTS_SPEAKER` in Vercel Project Settings → Environment Variables for the intended deployment environment.
3. Deploy through Vercel after reviewing the build and environment configuration. For a CLI deployment, authenticate `vercel` first, then run `npx vercel deploy --prod` from the repository root.
4. Verify the deployed application and `https://voice-khata-jade.vercel.app/api/health`.

Production application: [https://voice-khata-jade.vercel.app](https://voice-khata-jade.vercel.app).

## 17. Security considerations

- Sarvam credentials stay on the server and are read from environment variables.
- Transcripts and uploads are validated; audio uploads have a 4 MiB cap and are handled in memory rather than retained as application files.
- Provider output is validated with Zod before it can become a proposal or query classification.
- The API does not send local ledger entries, customer IDs, or balances to Sarvam.
- A voice proposal cannot write a transaction by itself; persistence requires the explicit review-and-confirm flow.
- Business query resolution runs locally and has no transaction-write path.
- Browser IndexedDB is local to that browser profile. Users should protect access to their device; this release does not provide server-side account authentication or cloud recovery.

## 18. Demo instructions

Open the [production application](https://voice-khata-jade.vercel.app). Add a test customer or supplier and create a manual ledger entry to explore local accounting. For voice features, grant microphone permission and ensure the deployment has a valid backend `SARVAM_API_KEY` and internet access. Review and confirm any transaction proposal only if you intend it to be saved in that browser's local ledger. Business query answers use records in that same browser; a new browser profile may have an empty ledger.

No demo records are automatically installed or overwritten.

## 19. Known limitations

- Live production tests for Saaras transcription, Sarvam intent/query classification, and Bulbul speech are not represented by mocked automated tests. See the current checklist for exact verification status.
- Telugu accents, Tenglish, names, amounts, and dates can be transcribed or classified incorrectly. Review every voice transaction proposal before confirming it.
- Browser storage may be cleared or evicted. There is no cloud backup, cross-device synchronization, account recovery, or supported export/import workflow.
- There is no native offline speech recognition or offline speech synthesis; all Sarvam voice operations need internet access.
- The app does not claim GST compliance, tax filing, or regulatory certification.
- Browser microphone permissions, install prompts, audio formats, and playback behavior vary by device and browser.
- No authentication or per-user abuse-control layer is currently documented as implemented for the public serverless API; provider-backed endpoints depend on deployment-level protections and Sarvam quotas.

## 20. Future roadmap

Potential follow-up work, subject to separate product decisions and implementation, includes user-controlled encrypted backup and restore, optional synchronization, stronger account and API abuse controls, wider device/browser testing, improved Telugu/Tenglish recognition review, and a dedicated data export workflow. None of these items should be treated as implemented until delivered and verified.

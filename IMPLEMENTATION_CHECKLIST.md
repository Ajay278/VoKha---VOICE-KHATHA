# VOICE KHATA Phased Implementation Checklist

This plan is based on the requirements supplied in the task. The repository was empty at inspection, so there was no existing implementation plan or source to reuse and no SQLite code to replace. Revisit this checklist when additional product requirements are available.

## Phase 1 — Offline accounting foundation

**Current status:** Phase 1 implementation is complete. Ledger semantics: customer sale increases customer balance; customer receipt reduces it; supplier purchase increases amount owed to supplier; supplier payment reduces it. All amounts entered are positive and transaction kind determines direction. Correcting an entry adds a linked reversal and replacement atomically; a void adds only the reversal.

- [x] Scaffold the Vite React TypeScript PWA and Node/Express TypeScript API as separate workspaces or clearly separated packages.
- [x] Configure strict TypeScript, build scripts, Vitest, and Playwright.
- [x] Define and Zod-validate the accounting domain: parties, immutable transaction entries, reversals, integer-paise amounts, timestamps, and stable IDs.
- [x] Add a Dexie schema and repository layer as the only accounting persistence path; do not add a cloud database.
- [x] Implement offline manual customer/supplier ledger entry and ledger/history views, including reversal-based correction.
- [x] Add responsive, touch-friendly Telugu-first UI with accessible form labels.
- [x] Add tests for paise-safe arithmetic, validation, persistence/reload, history, and reversal behavior.
- [x] Confirm the production build and manual accounting workflows without network access.

**Phase 1 acceptance boundary:** A user can create and review a manual accounting entry offline, close/reopen the app without losing it, and correct it with a visible reversal plus replacement entry. No AI-generated transaction workflow is included in this phase. Offline reload was verified after service-worker caching. Playwright's Vite server now starts in global setup and closes in global teardown.

## Phase 2A — Voice capture and transcription

- [x] Add microphone capture and a backend Saaras transcription endpoint with request limits and validated responses.
- [x] Add failure and retry states; retain manual accounting operation when providers are unavailable.
- [x] Saaras v4 transcription adapter uses the documented endpoint, multipart `file`, `model=saaras:v4`, `mode=transcribe`, `language_code=te-IN`, and the backend-only `api-subscription-key` header.
- [x] Upload validation rejects missing/unsupported/empty files and files larger than 4 MiB; audio stays in memory and is not written to disk or IndexedDB. The cap was reduced from 10 MiB to fit Vercel's 4.5 MiB default request limit with multipart overhead.
- [x] MediaRecorder UI requests microphone permission only after a user action, records for at most 25 seconds, and displays Telugu transcripts.
- [x] Tests cover mocked provider request/response, upload validation, missing configuration, provider timeout/network errors, fake microphone recording, transcript rendering, and no accounting writes.
- [ ] Live Saaras request remains unverified; automated provider calls are mocked.

## Phase 2B — Intent extraction (proposal-only scope)

- [x] Add `POST /api/voice/intent`, validate transcript input with Zod, and return only a validated intent proposal.
- [x] Call Sarvam Chat Completions v2 with `sarvam-105b-conversations`, `api-subscription-key`, strict `json_schema` response format, and backend-only credentials.
- [x] Handle network, timeout, overload, authentication, malformed provider response, and missing-key errors without exposing provider details.
- [x] Display proposed kind, party name, integer-paise amount, note, and clarification state in the browser without persistence.
- [x] Automated tests verify endpoint validation and mocked model request/response; Playwright verifies proposal display and zero ledger entries.
- [ ] Live Sarvam intent call remains unverified; automated provider tests are mocked.

**Phase boundary:** Phase 2B extracted and displayed intents only. Phase 2C adds the separate, user-confirmed transaction workflow below.

## Phase 2C — Transaction review, confirmation, and persistence

- [x] Reuse the existing ledger entry model and Dexie repository; add party-independent `cashSale` and `expense` kinds for explicitly requested workflows without changing party balances.
- [x] Match customer/supplier proposals against local parties; exact unique matches can be suggested, similar/ambiguous matches require selection, and unmatched parties require an explicit add action.
- [x] Add Telugu-first editable review for kind, party, integer-paise amount, description, payment method, date, and clarification.
- [x] Cancel leaves ledger entries unchanged; explicit confirmation is the only voice transaction write path.
- [x] Use a stable transcript proposal ID as the entry ID and an atomic Dexie transaction for idempotent duplicate protection.
- [x] Keep sales/receipts on customer balances and purchases/payments on supplier balances; expenses and cash sales do not affect those balances.
- [x] Add automated coverage for confirm/edit, double-click, cancel, ambiguous customer, missing supplier, purchase balance, expense, cash sale, invalid amount, and existing regressions.
- [ ] Live Sarvam call remains unverified; provider responses are mocked in automated tests.

## GitHub and Vercel preparation

- [x] Add a root Vercel Node.js catch-all that exports the current Express app as a function; local development continues using `server.ts` and Vite's existing proxy.
- [x] Add Vercel build/output configuration for the workspace-root monorepo.
- [x] Use server-only `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, and `SARVAM_LLM_MODEL`; no `VITE_*` secret is used.
- [x] Bypass `/api/*` in the service worker and add `Cache-Control: no-store` on API responses.
- [ ] Run a Vercel preview or production deployment and verify the deployed endpoints; account access and environment setup are required.
- [ ] Push to the user-provided GitHub remote after showing the exact files and getting approval. No remote existed at inspection; no commit or push has occurred.

## Verification results

**Run date:** 2026-12-27

- `npm audit --json` — passed; 0 vulnerabilities after upgrading Vitest to 4.1.12 and Zod to 4.6.7. Both upgrades were necessary because npm reported no secure release in the previously installed major ranges.
- `npm test` — passed; 10 tests across domain accounting and backend transcription adapter/endpoint.
- `npm run build` — passed for domain, API, and web. Vite emitted two upstream Zod/Rollup pure-comment warnings; output was generated successfully.
- `npm run test:e2e -- --reporter=list --workers=1 --timeout=15000` — passed; 6 Playwright cases, exit code 0. Covered reload persistence, credit correction, offline write/reversal, offline shell reload, fake microphone upload/transcript, and timeout UI.
- Phase 2B `npm test` — passed; 14 tests across domain, transcription, and intent adapter/endpoint.
- Phase 2B `npm run build` — passed for domain, API, and web. Vite reported two upstream Zod/Rollup pure-comment warnings; artifacts were generated.
- Phase 2B `npm run test:e2e -- --reporter=list --workers=1 --timeout=15000` — passed; 6 tests, including the new mocked intent proposal display and zero-entry check.
- Phase 2C `npm test` — passed; 16 tests across domain and backend.
- Phase 2C `npm run build` — passed for domain, API, and web. Vite reported two upstream Zod/Rollup pure-comment warnings.
- Phase 2C `npm run test:e2e -- --reporter=list --workers=1 --timeout=15000` — passed; 12 Playwright tests covering local accounting, offline behavior, voice review/edit/confirm, duplicate click, cancellation, ambiguous matching, explicit unmatched customer/supplier flows, purchase balance, expense, cash sale, and timeout. The confirmation case also reads IndexedDB and verifies edited paise amount, payment method, and date.
- Deployment-preparation regression run — `npm run typecheck` passed; `npm test` passed (17); `npm run build` passed; Playwright passed (13); `npm audit --json` passed (0 vulnerabilities). Vercel-hosted routing and real provider calls remain unverified until deployment.
- Phase 3A implementation run — `npm run typecheck` passed; `npm test` passed (22 tests across 4 files); `npm run build` passed for domain, API, and web. Vite emitted the two existing upstream Zod/Rollup annotation warnings. `npm audit --json` passed with 0 vulnerabilities.
- Phase 3A browser suite — not run after this change, per the user request to focus on implementation. The attempted baseline run before edits could not launch any of 13 Playwright tests because the Chromium executable was missing; installing Chromium was declined. New playback, replay, mute, and TTS-failure e2e cases were added but remain unverified.
- Phase 3A live Sarvam Bulbul request — not run. Automated tests use a mocked provider; no live-provider success is claimed.
- Phase 3B implementation run — `npm run typecheck` passed; `npm test` passed (34 tests across 6 files); `npm run build` passed for domain, API, and web; `npm audit --json` passed (0 vulnerabilities). Vite emitted the existing two upstream Zod/Rollup annotation warnings.
- Intent timestamp validation follow-up — `npm run typecheck` passed; `npm test` passed (35 tests across 6 files); `npm run build` passed. The intent adapter now accepts date-only and timezone-offset ISO timestamps and normalizes them to UTC before the browser review step.
- Phase 3B Playwright tests — new query/read-only coverage is present but not run because Chromium is unavailable and Playwright execution was deferred per user instruction.
- Phase 3B live Sarvam query classification — not run; provider behavior in automated tests is mocked.
- Live Sarvam requests — not run as part of automated verification. Provider calls in automated tests are mocked.

## Phase 3A — Bulbul Telugu confirmations

- [x] Add `POST /api/voice/speak` with Zod request validation, 2,500-character limit, supported language validation, backend-only credentials, and a decoded WAV response with no-store caching.
- [x] Configure Bulbul v4 Flash and the officially documented Telugu speaker `kavitha_te_conversation` through server environment variables.
- [x] Generate Telugu confirmations only after an explicit transaction save, using the saved transaction and the deterministic local balance; a speech error does not undo the transaction.
- [x] Add a persistent mute preference, replay button, loading and fallback UI, playback guard, and cleanup of audio resources.
- [x] Add mocked TTS adapter and endpoint tests for correct Sarvam request, Telugu configuration, validation, provider response, missing key, invalid speaker, timeout, rate limit, WAV output, and no-store response.
- [ ] Live Bulbul call and real browser playback are not verified.
- [ ] Browser automation could not run in this environment because Playwright Chromium is missing. Installing it was declined. The new browser cases are present but unverified.

## Phase 3B — Conversational business queries

- [x] Add separate query voice transcription and typed question paths with example suggestions.
- [x] Add the `POST /api/voice/query-intent` endpoint, strict Zod output schema, backend-only Sarvam credentials, and safe provider error handling.
- [x] Implement deterministic Dexie-backed customer/supplier balances, sales, expenses, last payment, top debtors, cash sales, local calendar boundaries, and reversal handling.
- [x] Ask users to select similar or ambiguous parties; do not create parties from queries.
- [x] Use Telugu responses and the shared Bulbul endpoint with mute/replay support.
- [x] Add tests for all supported query types, provider validation, boundary behavior, missing/ambiguous parties, and read-only calculations.
- [ ] Live Sarvam query and Playwright browser tests remain unverified.

## Phase 3C — Safe demo data

- Deferred per user instruction; demo data and demo controls have not been implemented.

## Phase 4 — Release readiness

- [ ] Document deployment, environment configuration, backups/export, privacy, and operational recovery.
- [ ] Verify production build, security boundaries, and supported-device behavior.
- [ ] Keep synchronization interfaces documented but unimplemented until a separate approved scope.

## Risks and dependencies

- **No baseline code or docs:** Existing product decisions, data shape, branding, and workflows cannot be inferred from this checkout. The checklist uses only the supplied requirements.
- **Provider credentials and access:** Saaras, Sarvam LLM, and Bulbul require backend credentials, account access, and current API details. Provider availability and quotas affect voice features, not offline accounting.
- **Telugu recognition quality:** Accents, code-switching, names, and spoken money amounts can produce ambiguous results. Require user review and confirmation; never auto-commit.
- **Money correctness:** Rupee/paise parsing, rounding, and reversal semantics need explicit domain tests and integer-only persisted values.
- **Browser storage lifecycle:** IndexedDB may be cleared or constrained by browsers/devices. Define export/backup expectations before production; avoid implying cloud backup.
- **PWA browser variance:** Microphone permissions, service worker caching, and storage behavior vary by browser. Test target Android browsers and install flows.
- **Authentication and abuse controls:** Before exposing provider-backed endpoints, define user/session identity, request limits, and abuse controls. Do not ship API keys to the client.
- **Testing dependencies:** Vitest 4.1.12 and Zod 4.6.7 replaced the audited vulnerable major ranges. Latest `npm audit` result: 0 vulnerabilities.

## Repository assessment at plan creation

- Reusable code: none found.
- SQLite references/code: none found.
- Existing test suite: none found.
- Existing requirements or implementation plan: none found; this file is the initial phased checklist.

# VOICE KHATA Implementation Plan

**Status:** Phases 1, 2A, 2B, and 2C are implemented with automated regression coverage. Phases 3A (Bulbul Telugu confirmations) and 3B (local conversational query flow) are implemented with mocked provider and deterministic domain coverage; live Sarvam and browser verification remain outstanding. Demo data in Phase 3C is deferred.

## Guiding boundaries

- Build incrementally; keep offline accounting first and independent of provider integrations.
- Use a frontend package and backend package with a small shared contract/domain package only where it avoids drift without coupling browser code to server concerns.
- IndexedDB/Dexie is the only accounting persistence in the MVP. Do not add SQLite or a cloud database.
- Keep all provider calls and credentials on the server.
- Provider output may populate a review draft. A user-confirmation action is the only path from that draft to a committed transaction.
- Use integer paise for all persisted and domain money values.
- Record corrections as reversal entries that refer to the original entry.

## Proposed repository shape

```text
apps/
  web/                 React + Vite PWA; local accounting UI and Dexie access
  api/                 Express API; validated Sarvam provider adapters
packages/
  domain/              Accounting types, schemas, and pure domain operations
```

This is a proposal, not an existing repository structure. Keep the initial setup as small as possible; add a shared package only if workspace tooling makes it straightforward.

## Phase 0 — Requirements and repository baseline

- [x] Inspect repository and record that it contains no source, package files, tests, SQLite code, or earlier plan.
- [x] Add project rules in `AGENTS.md`.
- [x] Add a phased checklist in `IMPLEMENTATION_CHECKLIST.md`.
- [x] Add this requirements baseline and implementation plan.
- [x] Resolve initial Phase 1 ledger decisions: customer/supplier are separate party types; sale/purchase increase the displayed balance; receipt/payment reduce it; amounts must be positive; corrections atomically add a linked reversal and replacement, while voids add only a reversal.

## Phase 1 — Offline accounting foundation

### Implementation

1. Scaffold Vite React TypeScript and Node/Express TypeScript projects, with strict TS configuration and clearly separated client/server environment variables.
2. Configure Vitest for domain and persistence tests and Playwright for real browser workflows; keep scripts runnable from the repository root.
3. Define validated domain records for parties, transactions, and reversals. Use stable IDs, integer paise, explicit transaction kind/direction, timestamps, and optional notes. Define whether balance is derived from ledger entries; prefer derived balance to a mutable duplicated balance.
4. Implement pure domain operations for creating entries and linked reversals. Enforce valid positive amounts and reversal linkage/amount rules.
5. Implement Dexie schema and repository methods. Keep writes in explicit user actions and commit a correction's reversal and replacement atomically in an IndexedDB transaction.
6. Build a Telugu-first, responsive shell with party list/detail, ledger history, manual entry form, and correction flow. Ensure the essential paths do not make network requests.
7. Add PWA manifest and an appropriately scoped app-shell service worker. Do not claim offline install behavior until verified in supported browsers.
8. Add unit and browser tests for money parsing/formatting, validation, create/read/reload, balances, reversal visibility, and offline operation.

### Phase 1 acceptance gate

- [x] Production build succeeds.
- [x] Domain and API unit/integration tests pass (10 tests).
- [x] In Playwright, create an entry, reload, and observe it in the ledger.
- [x] In Playwright, disconnect network and create/read an entry successfully.
- [x] Correct an entry and verify both original and reversal remain visible and the derived balance is correct.
- [x] Confirm no provider or cloud database is needed for these workflows.

**Phase 1 follow-up verification:** Credit sales are represented by one `sale` entry and balances are derived once from ledger entries. Offline shell reload was verified after service-worker caching. Playwright starts Vite from global setup and closes it from global teardown; the full e2e command exits successfully.

## Phase 2A — Microphone and Saaras transcription

- [x] Record microphone audio with a user-triggered permission request and supported WebM/Opus, MP4, or OGG/Opus MediaRecorder format.
- [x] Cap browser recording at 25 seconds and backend upload at 4 MiB; use in-memory Multer storage only. The upload cap was lowered from 10 MiB to stay below Vercel's default 4.5 MiB request-body cap including multipart overhead.
- [x] Validate upload type/size and Sarvam response; call Saaras v4 with `transcribe` and Telugu `te-IN` from the backend.
- [x] Display transcript and handle permission, format, network, provider, and timeout errors.
- [x] Keep this phase read-only for accounting; browser tests verify no entries are created.
- [x] Add mocked adapter/endpoint tests and browser recording/transcript tests.
- [ ] Live Sarvam smoke test (requires a configured server-side API key).

## Phase 2B — Sarvam intent proposals (proposal-only)

- [x] Add a Sarvam chat-completions adapter with strict JSON-schema response format and Zod validation.
- [x] Keep party matching out of this scope; no local party names or IDs are sent to Sarvam and no model-proposed ID is trusted.
- [x] Display the proposal only; do not add an editable transaction draft, confirmation, or ledger writes in this phase.
- [x] Mock provider output and verify malformed output is rejected and browser proposal flow leaves ledger empty.
- [ ] Run a live provider call with an authorized test transcript when desired.

## Phase 2C — Transaction review, confirmation, and persistence

- [x] Add a Telugu-first review screen with editable transaction kind, local party selection, amount, note, payment method, date, and uncertainty prompts.
- [x] Enforce customer parties for sale/receipt and supplier parties for purchase/payment. Ask for explicit selection for ambiguous matches and explicit approval before adding an unmatched party.
- [x] Extend the existing ledger entry model with party-independent `cashSale` and `expense` kinds; keep these out of receivable/payable balances.
- [x] Persist only on an explicit confirmation through `ledgerRepository.addVoiceEntryOnce`. The proposal's stable ID becomes the entry ID, so duplicate confirmation/retry is idempotent.
- [x] Preserve integer paise and existing reversal logic. Dexie live queries refresh party balances and history after a successful write.
- [x] Test cancellation, edited amount, double-click, ambiguous matching, missing supplier, purchase balance, expenses, cash sales, and existing Phase 1/2 regressions.
- [ ] Verify a live Sarvam intent call separately; browser/API tests use mocked provider responses.

## GitHub and Vercel preparation

- [x] Configure a single Vercel project at the workspace root, with the built Vite output in `apps/web/dist` and an Express app exported as a serverless Node.js function for `/api/*`.
- [x] Preserve Vite's proxy for local development and use same-origin API paths in production.
- [x] Keep Sarvam key/model configuration server-side, prevent API caching in the service worker and HTTP headers, and document the 4 MiB upload constraint.
- [ ] Verify Vercel's deployed health, transcription, and intent routes after a preview deployment and environment setup.
- [ ] Push only after reviewing the exact file list and explicit user approval.

## Phase 3A — Bulbul Telugu confirmations

- [x] Add Zod-validated `POST /api/voice/speak` with Telugu language default, a 2,500-character limit, WAV response, and no-store headers.
- [x] Keep Sarvam key and TTS calls on the backend; configure `SARVAM_TTS_MODEL` and `SARVAM_TTS_SPEAKER` server-side using Bulbul v4 Flash and the documented `kavitha_te_conversation` Telugu persona.
- [x] After an explicit ledger save, build confirmation text from the persisted entry and deterministic local party balance; request speech without tying TTS success to ledger persistence.
- [x] Add browser mute preference, replay action, loading/success/fallback state, duplicate request/playback guards, and audio resource cleanup.
- [x] Add mocked adapter and endpoint coverage for request configuration, validation, provider success/failure, missing key, invalid speaker, timeout, rate limit, WAV bytes, and no-store responses.
- [ ] Real Bulbul provider request and browser playback remain unverified.
- [ ] Playwright browser coverage remains unverified because Chromium is not installed in the current environment.

## Phase 3B — Conversational business queries

- [x] Add a separate validated `POST /api/voice/query-intent` endpoint using the configured Sarvam language model; query classification is separate from transaction intent extraction.
- [x] Keep model output limited to a strict query schema with no financial result fields, SQL, or executable content.
- [x] Add deterministic local query calculations for customer and supplier balances, daily/date/monthly sales, daily/monthly expenses, last customer payment, top debtors, and daily cash sales.
- [x] Use IndexedDB/Dexie as the only source for parties and ledger entries; apply reversal entries and local calendar boundaries.
- [x] Add cautious local party matching, explicit selection for similar/ambiguous names, and no automatic party creation.
- [x] Add a separate voice/text UI with transcript, interpreted query, Telugu answer, examples, mute and Bulbul replay.
- [x] Add unit/integration tests for the query schema, provider adapter, query endpoint, supported calculations, boundaries, reversals, empty data, missing/ambiguous parties, and no mutation.
- [ ] Live model/production query verification and Playwright execution remain outstanding.

## Phase 3C — Safe demo data

- Deferred per user instruction. No demo records, reset controls, or demo mode have been added.

## Phase 4 — Production readiness

- Document deployment, configuration, monitoring, data export/recovery, privacy, and support procedures.
- Review server endpoint protections and secret handling.
- Test target mobile browsers and PWA installation/update behavior.
- Decide and implement local export/import before making any backup claims.
- Keep future synchronization as a documented interface/design only; cloud sync requires a separately approved plan.

## Risks, dependencies, and mitigations

| Risk/dependency | Impact | Mitigation |
| --- | --- | --- |
| No starter code or product docs | Workflow and schema details are undecided | Use this baseline, record decisions, and resolve the open questions before finalizing Phase 1 behavior |
| Sarvam credentials/API access | Voice phases cannot be exercised end-to-end without access | Keep provider adapters server-side and mock contracts in tests; verify real provider behavior when credentials are available |
| Telugu and code-switched transcription ambiguity | Wrong party or amount proposal | Show transcript and editable structured proposal; require explicit confirmation |
| Paise conversion and reversal rules | Incorrect balances or audit history | Use integer-only domain values, pure operations, and targeted tests; define valid reversal semantics before coding |
| Browser storage eviction/device loss | Local data may be lost | Do not promise cloud backup; define and implement export/import before production readiness |
| Browser differences in microphone and PWA support | Inconsistent voice/install experience | Keep manual offline workflow independent and test the agreed browser/device matrix |
| Provider endpoint abuse or unauthorized use | Cost and data exposure | Decide identity/session model and rate/request limits before public deployment; never expose credentials |
| Service worker cache staleness | Users may run outdated app shell | Version and test cache updates; keep app-shell caching separate from ledger storage |

## Verification and reporting

- Run the relevant tests after each implementation change and report exact commands and results.
- Distinguish unit, browser, and live-provider verification. Mocked provider tests do not prove live integration.
- Do not state the PWA, offline behavior, voice flow, or provider integration is working until the corresponding acceptance checks have passed.

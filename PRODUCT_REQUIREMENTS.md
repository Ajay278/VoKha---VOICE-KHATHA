# VOICE KHATA Product Requirements

**Status:** Initial baseline, derived from the project brief. Open questions are listed at the end.

## 1. Product

VOICE KHATA is a mobile-first Telugu voice accounting progressive web app (PWA) for kirana shopkeepers. It helps a shopkeeper keep customer and supplier balances and transaction history, including when the device is offline. Voice is an assisted input path; the shopkeeper remains in control of every accounting write.

## 2. Goals

- Let a shopkeeper record and review day-to-day customer and supplier ledger activity on a phone.
- Keep accounting available offline with local IndexedDB persistence.
- Support Telugu voice input through Sarvam services when network and service access are available.
- Make generated transaction proposals understandable, editable, and explicitly confirmable.
- Preserve a traceable history when correcting or voiding an entry.
- Keep the design ready for a future synchronization layer without shipping cloud storage in the MVP.

## 3. Out of scope for MVP

- Supabase or any cloud database as the accounting store.
- Cloud synchronization, multi-device conflict handling, or shared accounts.
- Automatic accounting writes from AI output or speech recognition.
- Any claim of cloud backup or recovery.
- Inventory, invoicing, tax filing, payment processing, or bank integrations unless separately approved.

## 4. Frozen technology choices

| Area | Required choice |
| --- | --- |
| Web client | React, TypeScript, Vite, PWA |
| Local accounting storage | IndexedDB through Dexie.js; source of truth |
| API | Node.js, Express, TypeScript |
| Speech recognition | Sarvam Saaras, called by backend |
| Intent extraction | Sarvam language model, called by backend |
| Speech synthesis | Sarvam Bulbul, called by backend |
| Validation | Zod |
| Unit/integration tests | Vitest |
| Browser workflow tests | Playwright |

## 5. Functional requirements

### 5.1 Local accounting

- Users can create and view customer and supplier records and their ledger entries.
- Users can record a transaction with a party, transaction kind, amount, and date/time; optional notes may be supported.
- Persist all amounts as integer paise. Display rupees in a human-readable format without using floating point for stored or calculated amounts.
- The accounting workflow must work without network connectivity and without the API server.
- Data must remain available after app reload while browser storage remains available.
- A user can correct or void a committed entry by adding a reversal entry linked to the original. Preserve both records and expose the correction in history.
- Local persistence access must be behind a repository/domain boundary so a future sync adapter can be introduced without changing accounting rules.

### 5.2 Voice-assisted entry

- **Phase 2A:** Where online and configured, the user can record a short clip and request Telugu transcription through the backend Saaras integration. The app displays the transcript only; it does not save any accounting entry.
- **Later phase:** A Sarvam language model may turn a transcript into a typed proposal. The user must review and edit the proposal before an explicit confirmation can commit it through the accounting repository.
- Validate uploads and provider responses. Treat transcripts and model output as untrusted data.
- Provider failure or missing connectivity must not prevent manual offline accounting.
- API credentials must remain server-side.

### 5.3 Speech feedback

- Where online and configured, the backend may request Sarvam Bulbul speech output for a user-requested response or confirmation.
- Text-to-speech is feedback only and must not change accounting state.

## 6. Accounting and safety invariants

1. IndexedDB is the MVP accounting source of truth.
2. Accounting does not depend on AI, network, or backend availability.
3. Monetary values in domain state and persistence are integer paise.
4. AI produces proposals, never accounting mutations.
5. Every voice-generated transaction needs explicit confirmation.
6. Existing committed transaction history is not silently deleted or overwritten; corrections use linked reversal entries.
7. Provider secrets never enter frontend code or bundles.
8. Do not describe unimplemented or untested behavior as working.

## 7. Quality requirements

- Mobile-first layout with touch-sized controls and legible ledger information.
- Telugu-first user experience; handle Telugu text and names correctly. Exact localization coverage and fallback language remain to be decided.
- PWA shell should load from cache where supported; local accounting screens must remain usable offline after the app has been loaded/installed.
- Validate user input and external/provider data at boundaries with Zod.
- Keep TypeScript strict and separate presentation, domain, persistence, and provider concerns.
- Provide automated coverage for money calculations, validation, persistence, reversal behavior, and voice confirmation boundaries.
- Ensure the frontend can be built and served without provider credentials; provider-dependent flows should report configuration/service errors safely.

## 8. MVP acceptance criteria

- A user can create a party and record a manual ledger transaction while offline.
- The transaction remains after reload and appears in the correct ledger/history view.
- Money persistence and calculations use integer paise and pass tests for representative rupee/paise amounts.
- Correcting a committed transaction adds a linked reversal and preserves the original in history.
- When the voice workflow is implemented, a generated proposal is editable, and no record is written before explicit confirmation.
- AI/provider failures do not block manual offline accounting.
- No cloud database is present in the MVP accounting path and no API key is exposed to the client.

## 9. Open product decisions

- Initial transaction types are sale, receipt, purchase, and payment. Sale/purchase increase the party balance; receipt/payment reduce it. A positive balance means the customer owes the shop or the shop owes the supplier, depending on party type.
- Phase 1 includes party creation with a required name and customer/supplier type; phone and notes are optional.
- A correction adds a linked reversal and replacement atomically; voiding adds only a linked reversal.
- Whether dates can be backdated and how timezone/local date are handled.
- Export/import and local backup format, and the warning shown when browser storage is cleared.
- Authentication or device ownership model before exposing provider-backed endpoints.
- Supported browsers/devices and minimum PWA installation expectations.
- Exact Telugu copy, language switch/fallback behavior, and accessibility targets.
- Whether Bulbul output is required in the initial MVP or can be a later enhancement.

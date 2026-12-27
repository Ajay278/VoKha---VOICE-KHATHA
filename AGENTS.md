# VOICE KHATA Project Rules

## Product and architecture

- Build a mobile-first Telugu voice accounting PWA for kirana shopkeepers.
- Frontend: React, TypeScript, and Vite.
- Backend: Node.js, Express, and TypeScript.
- Use IndexedDB through Dexie.js as the accounting source of truth. The MVP must work offline; do not add Supabase or another cloud database.
- Keep boundaries suitable for future synchronization, but do not implement cloud synchronization in the MVP.
- Keep Sarvam credentials and provider calls on the backend. Use Sarvam Saaras for speech-to-text, a Sarvam language model for intent extraction, and Sarvam Bulbul for text-to-speech.
- Validate untrusted inputs and provider outputs with Zod.

## Accounting invariants

- Store monetary values as integer paise. Do not use floating-point values for persisted money or arithmetic.
- AI may propose structured intent only. It must never directly create, edit, or delete accounting records.
- Every voice-originated transaction must be shown for explicit user confirmation before it is committed.
- Preserve transaction history. Correct or void a committed transaction with reversal entries; do not erase or silently overwrite its history.
- Make offline accounting independent of network or AI availability.

## Engineering practices

- Use strict, readable TypeScript and explicit domain types; keep UI, domain logic, persistence, and provider integration separated.
- Validate at application boundaries. Treat browser storage and model output as untrusted input.
- Do not claim a feature is implemented unless it exists and has been verified. Report commands and actual results when tests are run.
- Add or change tests alongside behavior changes. Use Vitest for unit/integration coverage and Playwright for browser workflows when configured.
- Keep changes incremental. Before replacing or introducing architecture, inspect the current implementation and document the migration path.
- Never place secrets in frontend bundles, source control, logs, or user-visible error messages.

## Current repository status

- The initial checkout contained only Git metadata. The current baseline requirements and plans are in `PRODUCT_REQUIREMENTS.md`, `IMPLEMENTATION_PLAN.md`, and `IMPLEMENTATION_CHECKLIST.md`.
- Phase 1 uses the frozen local-first architecture. Phase 2A provides microphone recording and transcription; Phase 2B extracts structured intent; Phase 2C requires a user-reviewed, explicit confirmation before a voice transaction is persisted through the existing Dexie repository.
- Voice accounting writes must use the existing domain schema, integer-paise values, correct customer/supplier party types, and the stable proposal ID idempotency key. Expenses and cash sales are party-independent and must not affect customer/supplier balances.

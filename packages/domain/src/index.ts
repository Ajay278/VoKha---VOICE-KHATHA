import { z } from 'zod';

export const partyTypeSchema = z.enum(['customer', 'supplier']);
export const entryKindSchema = z.enum(['sale', 'receipt', 'purchase', 'payment', 'cashSale', 'expense']);
export const paymentMethodSchema = z.enum(['credit', 'cash', 'upi', 'bank', 'card', 'other']);
export const voiceTranscriptResultSchema = z.object({
  transcript: z.string().max(10_000),
  languageCode: z.string().nullable().optional(),
});

export const partySchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  type: partyTypeSchema,
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  createdAt: z.string().datetime(),
});

export const ledgerEntrySchema = z.object({
  id: z.string().min(1),
  partyId: z.string().min(1).optional(),
  kind: entryKindSchema,
  amountPaise: z.number().int().positive().safe(),
  occurredAt: z.string().datetime(),
  paymentMethod: paymentMethodSchema.optional(),
  note: z.string().trim().max(500).optional().or(z.literal('')),
  reversalOf: z.string().min(1).optional(),
}).superRefine((entry, context) => {
  const needsParty = entry.kind === 'sale' || entry.kind === 'receipt' || entry.kind === 'purchase' || entry.kind === 'payment';
  if (needsParty && !entry.partyId) context.addIssue({ code: 'custom', path: ['partyId'], message: 'This entry kind requires a party' });
  if (!needsParty && entry.partyId) context.addIssue({ code: 'custom', path: ['partyId'], message: 'Cash sales and expenses do not belong to a party ledger' });
});

export type PartyType = z.infer<typeof partyTypeSchema>;
export type EntryKind = z.infer<typeof entryKindSchema>;
export type Party = z.infer<typeof partySchema>;
export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;
export type VoiceTranscriptResult = z.infer<typeof voiceTranscriptResultSchema>;

export function signedPaise(entry: LedgerEntry): number {
  if (entry.kind === 'expense' || entry.kind === 'cashSale') return 0;
  const base = entry.kind === 'sale' || entry.kind === 'purchase' ? entry.amountPaise : -entry.amountPaise;
  return entry.reversalOf ? -base : base;
}

export function balancePaise(entries: readonly LedgerEntry[], partyId: string): number {
  return entries.reduce((sum, entry) => entry.partyId === partyId ? sum + signedPaise(entry) : sum, 0);
}

export function makeReversal(original: LedgerEntry, id: string, occurredAt = new Date().toISOString()): LedgerEntry {
  if (original.reversalOf) throw new Error('A reversal cannot be reversed');
  return ledgerEntrySchema.parse({ ...original, id, occurredAt, note: `వ్యతిరేక నమోదు: ${original.id}`, reversalOf: original.id });
}

export function formatRupees(amountPaise: number): string {
  if (!Number.isSafeInteger(amountPaise)) throw new Error('Amount must be a safe integer in paise');
  return new Intl.NumberFormat('te-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
    .format(amountPaise / 100);
}

export function parseRupeesToPaise(value: string): number {
  const normalized = value.trim().replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error('Enter an amount with up to two decimal places');
  const [rupees, paise = ''] = normalized.split('.');
  const result = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result <= 0) throw new Error('Amount must be greater than zero');
  return result;
}

import { z } from 'zod';
import { balancePaise, formatRupees, type LedgerEntry, type Party } from './index.js';

export const businessQueryTypeSchema = z.enum([
  'customer_balance', 'supplier_balance', 'daily_sales', 'date_sales', 'monthly_sales',
  'daily_expenses', 'monthly_expenses', 'customer_last_payment', 'top_debtors', 'daily_cash_sales', 'unknown',
]);
export const queryPeriodSchema = z.enum(['today', 'yesterday', 'current_month', 'previous_month', 'explicit_date', 'unspecified']);

export const businessQueryIntentSchema = z.object({
  type: businessQueryTypeSchema,
  partyName: z.string().trim().min(1).max(120).nullable(),
  period: queryPeriodSchema,
  date: z.string().date().nullable(),
  requiresClarification: z.boolean(),
  clarificationQuestion: z.string().trim().max(300).nullable(),
}).strict();
export type BusinessQueryIntent = z.infer<typeof businessQueryIntentSchema>;

export const businessQueryRequestSchema = z.object({
  transcript: z.string().trim().min(1).max(10_000),
}).strict();

export type BusinessQueryAnswer = {
  status: 'answered' | 'clarification' | 'not_found' | 'choose_party' | 'unknown';
  text: string;
  candidates?: Party[];
};

function normalizePartyName(name: string): string {
  return name.normalize('NFKC').trim().toLocaleLowerCase().replace(/[.,،]/g, '').replace(/\s+/g, ' ');
}

function nameSimilarity(left: string, right: string): number {
  const a = [...normalizePartyName(left)];
  const b = [...normalizePartyName(right)];
  if (!a.length || !b.length) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const previous = row[j] ?? 0;
      row[j] = Math.min((row[j - 1] ?? 0) + 1, previous + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = previous;
    }
  }
  return 1 - (row[b.length] ?? Math.max(a.length, b.length)) / Math.max(a.length, b.length);
}

function matchingParties(name: string, parties: readonly Party[], expectedType: Party['type']): Party[] {
  const eligible = parties.filter((party) => party.type === expectedType);
  const normalized = normalizePartyName(name);
  const exact = eligible.filter((party) => normalizePartyName(party.name) === normalized);
  if (exact.length) return exact;
  return eligible
    .map((party) => ({ party, score: nameSimilarity(party.name, name) }))
    .filter(({ score }) => score >= 0.62)
    .sort((left, right) => right.score - left.score)
    .map(({ party }) => party);
}

function localDay(date: Date): { start: Date; end: Date } {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return { start, end: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1) };
}

function monthRange(year: number, month: number): { start: Date; end: Date } {
  return { start: new Date(year, month, 1), end: new Date(year, month + 1, 1) };
}

function dateRange(intent: BusinessQueryIntent, now: Date): { start: Date; end: Date; label: string } | null {
  const dateLabel = (date: Date) => new Intl.DateTimeFormat('te-IN', { dateStyle: 'long' }).format(date);
  if (intent.period === 'today') {
    const range = localDay(now);
    return { ...range, label: 'ఈరోజు' };
  }
  if (intent.period === 'yesterday') {
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return { ...localDay(yesterday), label: 'నిన్న' };
  }
  if (intent.period === 'current_month' || intent.period === 'previous_month') {
    const monthOffset = intent.period === 'previous_month' ? -1 : 0;
    const range = monthRange(now.getFullYear(), now.getMonth() + monthOffset);
    return { ...range, label: monthOffset ? 'గత నెల' : 'ఈ నెల' };
  }
  if (intent.period === 'explicit_date' && intent.date) {
    const [year, month, day] = intent.date.split('-').map(Number);
    if (!year || !month || !day) return null;
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return { ...localDay(date), label: dateLabel(date) };
  }
  return null;
}

function signedTotal(entries: readonly LedgerEntry[], kinds: readonly LedgerEntry['kind'][], range: { start: Date; end: Date }): number {
  return entries.reduce((total, entry) => {
    if (!kinds.includes(entry.kind)) return total;
    const occurredAt = new Date(entry.occurredAt);
    if (occurredAt < range.start || occurredAt >= range.end) return total;
    return total + (entry.reversalOf ? -entry.amountPaise : entry.amountPaise);
  }, 0);
}

function balanceAnswer(party: Party, amountPaise: number): string {
  if (party.type === 'customer') {
    if (amountPaise > 0) return `${party.name} గారి దగ్గర ${formatRupees(amountPaise)} బాకీ ఉంది.`;
    if (amountPaise < 0) return `${party.name} గారి ఖాతాలో ${formatRupees(-amountPaise)} ముందస్తు జమ ఉంది.`;
    return `${party.name} గారి ఖాతాలో ప్రస్తుతం బాకీ లేదు.`;
  }
  if (amountPaise > 0) return `${party.name} కు మనం ${formatRupees(amountPaise)} చెల్లించాలి.`;
  if (amountPaise < 0) return `${party.name} ఖాతాలో ${formatRupees(-amountPaise)} ముందస్తు చెల్లింపు ఉంది.`;
  return `${party.name} కు ప్రస్తుతం చెల్లించాల్సిన బాకీ లేదు.`;
}

export function resolveBusinessQuery(
  intent: BusinessQueryIntent,
  parties: readonly Party[],
  entries: readonly LedgerEntry[],
  now = new Date(),
  selectedPartyId?: string,
): BusinessQueryAnswer {
  if (intent.type === 'unknown') return { status: 'unknown', text: 'ఈ ప్రశ్నను అర్థం చేసుకోలేకపోయాను. అమ్మకాలు, ఖర్చులు లేదా ఖాతా బాకీ గురించి అడగండి.' };
  if (intent.requiresClarification) return { status: 'clarification', text: intent.clarificationQuestion || 'మీ ప్రశ్నను ఇంకాస్త స్పష్టంగా చెప్పండి.' };

  if (intent.type === 'customer_balance' || intent.type === 'customer_last_payment' || intent.type === 'supplier_balance') {
    const expectedType = intent.type === 'supplier_balance' ? 'supplier' : 'customer';
    if (!intent.partyName) return { status: 'clarification', text: `ఏ ${expectedType === 'customer' ? 'కస్టమర్' : 'సరఫరాదారు'} ఖాతా గురించి అడుగుతున్నారు?` };
    const candidates = matchingParties(intent.partyName, parties, expectedType);
    const exactCandidates = parties.filter((candidate) => candidate.type === expectedType && normalizePartyName(candidate.name) === normalizePartyName(intent.partyName ?? ''));
    const party = selectedPartyId
      ? candidates.find((candidate) => candidate.id === selectedPartyId)
      : exactCandidates.length === 1 ? exactCandidates[0] : undefined;
    if (!party) {
      if (candidates.length > 1) return { status: 'choose_party', text: `మీరు ఏ ${expectedType === 'customer' ? 'కస్టమర్' : 'సరఫరాదారు'} గురించి అడుగుతున్నారు?`, candidates };
      if (candidates.length === 1) return { status: 'choose_party', text: `ఈ ఖాతానా అని నిర్ధారించండి:`, candidates };
      return { status: 'not_found', text: `${intent.partyName} పేరుతో ${expectedType === 'customer' ? 'కస్టమర్' : 'సరఫరాదారు'} ఖాతా కనిపించలేదు.` };
    }
    if (intent.type === 'customer_last_payment') {
      const reversedIds = new Set(entries.flatMap((entry) => entry.reversalOf ? [entry.reversalOf] : []));
      const lastPayment = entries
        .filter((entry) => entry.partyId === party.id && entry.kind === 'receipt' && !entry.reversalOf && !reversedIds.has(entry.id))
        .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))[0];
      if (!lastPayment) return { status: 'answered', text: `${party.name} గారి నుంచి ఇంకా చెల్లింపు నమోదు కాలేదు.` };
      const date = new Intl.DateTimeFormat('te-IN', { dateStyle: 'medium' }).format(new Date(lastPayment.occurredAt));
      return { status: 'answered', text: `${party.name} గారి చివరి చెల్లింపు ${date} న ${formatRupees(lastPayment.amountPaise)}.` };
    }
    return { status: 'answered', text: balanceAnswer(party, balancePaise(entries, party.id)) };
  }

  if (intent.type === 'top_debtors') {
    const debtors = parties.filter((party) => party.type === 'customer')
      .map((party) => ({ party, balance: balancePaise(entries, party.id) }))
      .filter(({ balance }) => balance > 0)
      .sort((left, right) => right.balance - left.balance)
      .slice(0, 5);
    if (!debtors.length) return { status: 'answered', text: 'ప్రస్తుతం బాకీ ఉన్న కస్టమర్లు లేరు.' };
    return { status: 'answered', text: `ఎక్కువ బాకీ ఉన్న కస్టమర్లు: ${debtors.map(({ party, balance }) => `${party.name} ${formatRupees(balance)}`).join(', ')}.` };
  }

  const monthly = intent.type === 'monthly_sales' || intent.type === 'monthly_expenses';
  const defaultPeriod = monthly ? 'current_month' : 'today';
  const periodIntent = intent.period === 'unspecified' ? { ...intent, period: defaultPeriod as BusinessQueryIntent['period'] } : intent;
  const range = dateRange(periodIntent, now);
  if (!range) return { status: 'clarification', text: intent.type === 'date_sales' ? 'ఏ తేదీ అమ్మకాలు చూడాలి?' : 'ఏ తేదీ లేదా కాలాన్ని చూడాలి?' };

  if (intent.type === 'daily_sales' || intent.type === 'date_sales' || intent.type === 'monthly_sales') {
    const total = signedTotal(entries, ['sale', 'cashSale'], range);
    const title = intent.type === 'monthly_sales' ? 'మొత్తం అమ్మకాలు' : 'మొత్తం అమ్మకాలు';
    return { status: 'answered', text: total > 0 ? `${range.label} ${title} ${formatRupees(total)}.` : `${range.label} ఇంకా అమ్మకాలు నమోదు కాలేదు.` };
  }
  if (intent.type === 'daily_cash_sales') {
    const total = signedTotal(entries, ['cashSale'], range);
    return { status: 'answered', text: total > 0 ? `${range.label} నగదు అమ్మకాలు ${formatRupees(total)}.` : `${range.label} నగదు అమ్మకాలు నమోదు కాలేదు.` };
  }
  if (intent.type === 'daily_expenses' || intent.type === 'monthly_expenses') {
    const total = signedTotal(entries, ['expense'], range);
    return { status: 'answered', text: total > 0 ? `${range.label} మొత్తం ఖర్చులు ${formatRupees(total)}.` : `${range.label} ఇంకా ఖర్చులు నమోదు కాలేదు.` };
  }

  return { status: 'unknown', text: 'ఈ ప్రశ్నను అర్థం చేసుకోలేకపోయాను.' };
}

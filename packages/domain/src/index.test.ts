import { describe, expect, it } from 'vitest';
import { balancePaise, ledgerEntrySchema, makeReversal, parseRupeesToPaise, signedPaise, type LedgerEntry } from './index.js';

const entry = (id: string, kind: LedgerEntry['kind'], amountPaise = 12550): LedgerEntry => ({
  id, ...(['cashSale', 'expense'].includes(kind) ? {} : { partyId: 'p1' }), kind, amountPaise, occurredAt: '2026-12-27T12:00:00.000Z',
});

describe('integer-paise accounting', () => {
  it('parses rupees without floating-point persistence', () => {
    expect(parseRupeesToPaise('1,234.05')).toBe(123405);
    expect(() => parseRupeesToPaise('2.009')).toThrow();
    expect(() => parseRupeesToPaise('0')).toThrow();
  });

  it('validates positive safe integer amounts', () => {
    expect(ledgerEntrySchema.safeParse(entry('e1', 'sale')).success).toBe(true);
    expect(ledgerEntrySchema.safeParse({ ...entry('e1', 'sale'), amountPaise: 12.5 }).success).toBe(false);
  });

  it('requires parties for receivable/payable entries and keeps expenses separate from sales', () => {
    expect(ledgerEntrySchema.safeParse({ ...entry('e1', 'sale'), partyId: undefined }).success).toBe(false);
    expect(ledgerEntrySchema.safeParse(entry('e2', 'expense')).success).toBe(true);
    expect(ledgerEntrySchema.safeParse({ ...entry('e3', 'expense'), partyId: 'p1' }).success).toBe(false);
    expect(signedPaise(entry('e4', 'expense'))).toBe(0);
    expect(signedPaise(entry('e5', 'cashSale'))).toBe(0);
  });

  it('derives balances and keeps reversals visible while canceling their effect', () => {
    const sale = entry('e1', 'sale');
    const reversal = makeReversal(sale, 'e2');
    expect(signedPaise(reversal)).toBe(-12550);
    expect(balancePaise([sale, reversal, entry('e3', 'receipt', 2500)], 'p1')).toBe(-2500);
  });

  it('posts a customer credit sale exactly once and nets later receipts', () => {
    const creditSale = entry('sale-1', 'sale', 75000);
    const receipt = entry('receipt-1', 'receipt', 20000);
    expect(balancePaise([creditSale], 'p1')).toBe(75000);
    expect(balancePaise([creditSale, receipt], 'p1')).toBe(55000);
  });

  it('keeps cash sales and expenses out of customer and supplier balances', () => {
    const cashSale = entry('cash-1', 'cashSale', 50000);
    const expense = entry('expense-1', 'expense', 12000);
    const purchase = entry('purchase-1', 'purchase', 30000);
    const payment = entry('payment-1', 'payment', 5000);
    expect(balancePaise([cashSale, expense, purchase, payment], 'p1')).toBe(25000);
    expect(balancePaise([cashSale, expense], 'p-other')).toBe(0);
  });

  it('rejects reversing a reversal', () => {
    expect(() => makeReversal(makeReversal(entry('e1', 'purchase'), 'e2'), 'e3')).toThrow();
  });
});

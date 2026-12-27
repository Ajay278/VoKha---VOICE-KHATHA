import { describe, expect, it } from 'vitest';
import { makeReversal, type LedgerEntry, type Party } from './index.js';
import { businessQueryIntentSchema, resolveBusinessQuery, type BusinessQueryIntent } from './queries.js';

const customer: Party = { id: 'c1', name: 'రమేష్', type: 'customer', createdAt: '2026-01-01T00:00:00.000Z' };
const supplier: Party = { id: 's1', name: 'సురేష్ డిస్ట్రిబ్యూటర్స్', type: 'supplier', createdAt: '2026-01-01T00:00:00.000Z' };
const entry = (id: string, kind: LedgerEntry['kind'], amountPaise: number, occurredAt: string, partyId?: string): LedgerEntry => ({
  id, kind, amountPaise, occurredAt, ...((kind === 'sale' || kind === 'receipt' || kind === 'purchase' || kind === 'payment') && partyId ? { partyId } : {}),
});
const query = (type: BusinessQueryIntent['type'], overrides: Partial<BusinessQueryIntent> = {}): BusinessQueryIntent => ({
  type, partyName: null, period: 'unspecified', date: null, requiresClarification: false, clarificationQuestion: null, ...overrides,
});

describe('local business query calculations', () => {
  it('calculates customer and supplier balances using repayments and supplier payments', () => {
    const entries = [
      entry('sale1', 'sale', 100_000, '2026-12-27T09:00:00.000Z', customer.id),
      entry('receipt1', 'receipt', 30_000, '2026-12-27T10:00:00.000Z', customer.id),
      entry('purchase1', 'purchase', 250_000, '2026-12-27T11:00:00.000Z', supplier.id),
      entry('payment1', 'payment', 50_000, '2026-12-27T12:00:00.000Z', supplier.id),
    ];
    expect(resolveBusinessQuery(query('customer_balance', { partyName: 'రమేష్' }), [customer, supplier], entries).text).toContain('₹700.00');
    expect(resolveBusinessQuery(query('supplier_balance', { partyName: 'సురేష్ డిస్ట్రిబ్యూటర్స్' }), [customer, supplier], entries).text).toContain('₹2,000.00');
  });

  it('applies reversal entries and excludes reversed customer payments from last-payment answers', () => {
    const sale = entry('sale1', 'sale', 90_000, '2026-12-27T08:00:00.000Z', customer.id);
    const receipt = entry('receipt1', 'receipt', 20_000, '2026-12-27T09:00:00.000Z', customer.id);
    const reversal = makeReversal(receipt, 'reversal1', '2026-12-27T10:00:00.000Z');
    const laterReceipt = entry('receipt2', 'receipt', 10_000, '2026-12-27T11:00:00.000Z', customer.id);
    const entries = [sale, receipt, reversal, laterReceipt];
    expect(resolveBusinessQuery(query('customer_balance', { partyName: customer.name }), [customer], entries).text).toContain('₹800.00');
    expect(resolveBusinessQuery(query('customer_last_payment', { partyName: customer.name }), [customer], entries).text).toContain('₹100.00');
  });

  it('calculates daily sales, cash sales, expenses, and monthly totals at local boundaries', () => {
    const now = new Date(2026, 11, 1, 12);
    const entries = [
      entry('credit-today', 'sale', 50_000, new Date(2026, 11, 1, 9).toISOString(), customer.id),
      entry('cash-today', 'cashSale', 20_000, new Date(2026, 11, 1, 10).toISOString()),
      entry('expense-today', 'expense', 5_000, new Date(2026, 11, 1, 11).toISOString()),
      entry('sale-prev-month', 'sale', 80_000, new Date(2026, 10, 30, 12).toISOString(), customer.id),
      entry('receipt-today', 'receipt', 40_000, new Date(2026, 11, 1, 11, 30).toISOString(), customer.id),
    ];
    expect(resolveBusinessQuery(query('daily_sales', { period: 'today' }), [customer], entries, now).text).toContain('₹700.00');
    expect(resolveBusinessQuery(query('daily_cash_sales', { period: 'today' }), [customer], entries, now).text).toContain('₹200.00');
    expect(resolveBusinessQuery(query('daily_expenses', { period: 'today' }), [customer], entries, now).text).toContain('₹50.00');
    expect(resolveBusinessQuery(query('monthly_sales', { period: 'current_month' }), [customer], entries, now).text).toContain('₹700.00');
    expect(resolveBusinessQuery(query('monthly_expenses', { period: 'current_month' }), [customer], entries, now).text).toContain('₹50.00');
    expect(resolveBusinessQuery(query('date_sales', { period: 'yesterday' }), [customer], entries, now).text).toContain('₹800.00');
  });

  it('handles empty ledgers and missing or ambiguous parties without guessing', () => {
    expect(resolveBusinessQuery(query('daily_sales', { period: 'today' }), [], [], new Date(2026, 0, 1)).text).toContain('అమ్మకాలు నమోదు కాలేదు');
    expect(resolveBusinessQuery(query('customer_balance', { partyName: 'లేని పేరు' }), [], []).status).toBe('not_found');
    const otherCustomer = { ...customer, id: 'c2' };
    const ambiguous = resolveBusinessQuery(query('customer_balance', { partyName: customer.name }), [customer, otherCustomer], []);
    expect(ambiguous.status).toBe('choose_party');
    expect(ambiguous.candidates).toHaveLength(2);
    const approximate = resolveBusinessQuery(query('customer_balance', { partyName: 'రమేశ్' }), [customer], []);
    expect(approximate.status).toBe('choose_party');
    expect(approximate.candidates).toEqual([customer]);
  });

  it('sorts top debtors and does not mutate local parties or entries', () => {
    const otherCustomer: Party = { ...customer, id: 'c2', name: 'లక్ష్మి' };
    const entries = [
      entry('sale1', 'sale', 50_000, '2026-12-27T09:00:00.000Z', customer.id),
      entry('sale2', 'sale', 75_000, '2026-12-27T10:00:00.000Z', otherCustomer.id),
    ];
    const before = JSON.stringify({ parties: [customer, otherCustomer], entries });
    const result = resolveBusinessQuery(query('top_debtors'), [customer, otherCustomer], entries);
    expect(result.text.indexOf('లక్ష్మి')).toBeLessThan(result.text.indexOf('రమేష్'));
    expect(JSON.stringify({ parties: [customer, otherCustomer], entries })).toBe(before);
  });

  it('answers cash and empty monthly-expense queries and keeps unknown intent safe', () => {
    expect(resolveBusinessQuery(query('daily_cash_sales', { period: 'today' }), [], [], new Date(2026, 0, 1)).text).toContain('నగదు అమ్మకాలు నమోదు కాలేదు');
    expect(resolveBusinessQuery(query('monthly_expenses', { period: 'current_month' }), [], [], new Date(2026, 0, 1)).text).toContain('ఖర్చులు నమోదు కాలేదు');
    expect(resolveBusinessQuery(query('unknown'), [], []).status).toBe('unknown');
    expect(resolveBusinessQuery(query('customer_balance', { partyName: null }), [], []).status).toBe('clarification');
  });

  it('rejects model output that attempts to include a financial result', () => {
    const parsed = businessQueryIntentSchema.safeParse({
      type: 'customer_balance', partyName: 'రమేష్', period: 'unspecified', date: null,
      requiresClarification: false, clarificationQuestion: null, amountPaise: 250000,
    });
    expect(parsed.success).toBe(false);
  });
});

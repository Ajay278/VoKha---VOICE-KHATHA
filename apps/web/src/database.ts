import Dexie, { type Table } from 'dexie';
import { balancePaise, makeReversal, partySchema, ledgerEntrySchema, type LedgerEntry, type Party } from '@voice-khata/domain';

class KhataDatabase extends Dexie {
  parties!: Table<Party, string>;
  entries!: Table<LedgerEntry, string>;

  constructor() {
    super('voice-khata');
    this.version(1).stores({ parties: 'id, name, type', entries: 'id, partyId, occurredAt, reversalOf' });
  }
}

export const database = new KhataDatabase();

export const ledgerRepository = {
  async addParty(input: Omit<Party, 'id' | 'createdAt'>): Promise<Party> {
    const party = partySchema.parse({ ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
    await database.parties.add(party);
    return party;
  },

  async addEntry(input: Omit<LedgerEntry, 'id' | 'occurredAt'> & { occurredAt?: string }): Promise<LedgerEntry> {
    return this.addEntryWithId(crypto.randomUUID(), input);
  },

  async addVoiceEntryOnce(proposalId: string, input: Omit<LedgerEntry, 'id' | 'occurredAt'> & { occurredAt?: string }): Promise<LedgerEntry> {
    if (!proposalId.trim()) throw new Error('సూచన గుర్తింపు లేదు');
    return this.addEntryWithId(proposalId, input, true);
  },

  async addEntryWithId(id: string, input: Omit<LedgerEntry, 'id' | 'occurredAt'> & { occurredAt?: string }, idempotent = false): Promise<LedgerEntry> {
    const entry = ledgerEntrySchema.parse({ ...input, id, occurredAt: input.occurredAt ?? new Date().toISOString() });
    await database.transaction('rw', database.parties, database.entries, async () => {
      if (idempotent) {
        const existing = await database.entries.get(entry.id);
        if (existing) {
          const { occurredAt: _occurredAt, ...existingIntent } = existing;
          const { occurredAt: _newOccurredAt, ...newIntent } = entry;
          if (JSON.stringify(existingIntent) === JSON.stringify(newIntent)) return;
          throw new Error('ఈ లావాదేవీ ఇప్పటికే వేరే వివరాలతో నమోదైంది');
        }
      }
      const expectedType = entry.kind === 'sale' || entry.kind === 'receipt' ? 'customer' : entry.kind === 'purchase' || entry.kind === 'payment' ? 'supplier' : null;
      if (expectedType) {
        const party = entry.partyId ? await database.parties.get(entry.partyId) : undefined;
        if (!party) throw new Error('ఖాతాదారు కనిపించలేదు');
        if (party.type !== expectedType) throw new Error(expectedType === 'customer' ? 'ఈ లావాదేవీకి కస్టమర్ ఖాతా ఎంచుకోండి' : 'ఈ లావాదేవీకి సరఫరాదారు ఖాతా ఎంచుకోండి');
      }
      await database.entries.add(entry);
    });
    return entry;
  },

  async reverseEntry(entryId: string): Promise<LedgerEntry> {
    return database.transaction('rw', database.entries, async () => {
      const original = await database.entries.get(entryId);
      if (!original) throw new Error('నమోదు కనిపించలేదు');
      if (original.reversalOf) throw new Error('ఈ నమోదు ఇప్పటికే రద్దు నమోదు');
      const existingReversal = await database.entries.where('reversalOf').equals(entryId).first();
      if (existingReversal) throw new Error('ఈ నమోదు ఇప్పటికే రద్దు చేయబడింది');
      const reversal = makeReversal(original, crypto.randomUUID());
      await database.entries.add(reversal);
      return reversal;
    });
  },

  async correctEntry(entryId: string, replacementInput: Pick<LedgerEntry, 'kind' | 'amountPaise' | 'note'>): Promise<LedgerEntry> {
    return database.transaction('rw', database.parties, database.entries, async () => {
      const original = await database.entries.get(entryId);
      if (!original) throw new Error('నమోదు కనిపించలేదు');
      if (original.reversalOf) throw new Error('రద్దు నమోదును సరిచేయలేరు');
      if (await database.entries.where('reversalOf').equals(entryId).first()) throw new Error('ఈ నమోదు ఇప్పటికే సరిచేయబడింది');
      if (original.partyId && !await database.parties.get(original.partyId)) throw new Error('ఖాతాదారు కనిపించలేదు');

      const occurredAt = new Date().toISOString();
      const reversal = makeReversal(original, crypto.randomUUID(), occurredAt);
      const replacement = ledgerEntrySchema.parse({
        ...replacementInput,
        id: crypto.randomUUID(),
        partyId: original.partyId,
        occurredAt,
      });
      await database.entries.bulkAdd([reversal, replacement]);
      return replacement;
    });
  },

  async balance(partyId: string): Promise<number> {
    return balancePaise(await database.entries.where('partyId').equals(partyId).toArray(), partyId);
  },
};

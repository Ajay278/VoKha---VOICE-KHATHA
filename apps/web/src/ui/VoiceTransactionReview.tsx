import { useMemo, useRef, useState } from 'react';
import { formatRupees, parseRupeesToPaise, type EntryKind, type Party, type PartyType } from '@voice-khata/domain';
import type { VoiceIntent } from './VoiceRecorder';
import './voice-review.css';

const kinds: Record<EntryKind, string> = {
  sale: 'క్రెడిట్ అమ్మకం', receipt: 'కస్టమర్ నుంచి వసూలు', purchase: 'సరఫరాదారు నుంచి కొనుగోలు',
  payment: 'సరఫరాదారుకు చెల్లింపు', cashSale: 'నగదు అమ్మకం', expense: 'ఖర్చు',
};
const methodLabels = { credit: 'అప్పు', cash: 'నగదు', upi: 'UPI', bank: 'బ్యాంక్', card: 'కార్డు', other: 'ఇతర' } as const;
type PaymentMethod = keyof typeof methodLabels;
export type VoiceEntryConfirmation = {
  proposalId: string; kind: EntryKind; partyId?: string; amountPaise: number;
  note: string; paymentMethod?: PaymentMethod; occurredAt: string;
};

function expectedPartyType(kind: EntryKind): PartyType | null {
  if (kind === 'sale' || kind === 'receipt') return 'customer';
  if (kind === 'purchase' || kind === 'payment') return 'supplier';
  return null;
}
function normalizeName(value: string) { return value.trim().toLocaleLowerCase().replace(/\s+/g, ' '); }
function nameSimilarity(left: string, right: string): number {
  const a = [...normalizeName(left)]; const b = [...normalizeName(right)];
  if (!a.length || !b.length) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const old = row[j] ?? 0;
      row[j] = Math.min((row[j - 1] ?? 0) + 1, old + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = old;
    }
  }
  return 1 - (row[b.length] ?? Math.max(a.length, b.length)) / Math.max(a.length, b.length);
}
function localDateTimeValue(iso: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function VoiceTransactionReview({
  intent, proposalId, parties, onConfirm, onCancel, onAddParty,
}: {
  intent: VoiceIntent; proposalId: string; parties: readonly Party[];
  onConfirm: (entry: VoiceEntryConfirmation) => Promise<void>;
  onCancel: () => void;
  onAddParty: (name: string, type: PartyType) => Promise<Party>;
}) {
  const [kind, setKind] = useState<EntryKind | ''>(intent.kind ?? '');
  const [partyName, setPartyName] = useState(intent.partyName ?? '');
  const [amount, setAmount] = useState(intent.amountPaise === null ? '' : `${Math.floor(intent.amountPaise / 100)}.${String(intent.amountPaise % 100).padStart(2, '0')}`);
  const [note, setNote] = useState(intent.note ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>(intent.paymentMethod ?? '');
  const [occurredAt, setOccurredAt] = useState(localDateTimeValue(intent.occurredAt));
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirming = useRef(false);
  const requiredType = kind ? expectedPartyType(kind) : null;
  const candidates = useMemo(() => {
    if (!requiredType || !partyName.trim()) return [];
    const eligible = parties.filter((party) => party.type === requiredType);
    const exact = eligible.filter((party) => normalizeName(party.name) === normalizeName(partyName));
    if (exact.length) return exact;
    return eligible.filter((party) => nameSimilarity(party.name, partyName) >= 0.62)
      .sort((a, b) => nameSimilarity(b.name, partyName) - nameSimilarity(a.name, partyName));
  }, [parties, partyName, requiredType]);
  const exactUnique = candidates.length === 1 && normalizeName(candidates[0]?.name ?? '') === normalizeName(partyName);
  const activePartyId = selectedPartyId || (exactUnique ? candidates[0]?.id ?? '' : '');
  const needsParty = Boolean(requiredType);
  const unresolvedParty = needsParty && !parties.some((party) => party.id === activePartyId && party.type === requiredType);

  async function confirm() {
    if (confirming.current || busy) return;
    confirming.current = true;
    setBusy(true); setError('');
    try {
      if (!kind) throw new Error('లావాదేవీ రకాన్ని ఎంచుకోండి.');
      let amountPaise: number;
      try { amountPaise = parseRupeesToPaise(amount); }
      catch { throw new Error('సున్నా కంటే ఎక్కువ మొత్తాన్ని రూపాయలు, పైసలతో సరిగ్గా నమోదు చేయండి.'); }
      if (unresolvedParty) throw new Error(requiredType === 'customer' ? 'సరైన కస్టమర్ ఖాతాను ఎంచుకోండి లేదా కొత్త ఖాతాను జోడించండి.' : 'సరైన సరఫరాదారు ఖాతాను ఎంచుకోండి లేదా కొత్త ఖాతాను జోడించండి.');
      const date = new Date(occurredAt);
      if (!occurredAt || Number.isNaN(date.getTime())) throw new Error('చెల్లుబాటు అయ్యే తేదీ, సమయం ఇవ్వండి.');
      await onConfirm({ proposalId, kind, ...(needsParty ? { partyId: activePartyId } : {}), amountPaise, note: note.trim(), ...(paymentMethod ? { paymentMethod } : {}), occurredAt: date.toISOString() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'నమోదు చేయలేకపోయాం.');
      confirming.current = false;
    } finally { setBusy(false); }
  }

  async function addParty() {
    if (!requiredType || !partyName.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const party = await onAddParty(partyName.trim(), requiredType);
      setSelectedPartyId(party.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ఖాతా జోడించలేకపోయాం.'); }
    finally { setBusy(false); }
  }

  return <section className="voice-review" aria-labelledby="voice-review-title">
    <div className="voice-review-heading"><div><p className="eyebrow">మీరు పరిశీలించి నిర్ధారించండి</p><h3 id="voice-review-title">లావాదేవీ సమీక్ష</h3></div><span>ఇంకా సేవ్ కాలేదు</span></div>
    {intent.needsClarification && <p className="review-clarification" role="status">{intent.clarification ?? 'కొన్ని వివరాలు స్పష్టంగా లేవు. దయచేసి సరిచూడండి.'}</p>}
    <label>లావాదేవీ రకం<select value={kind} onChange={(event) => { setKind(event.target.value as EntryKind | ''); setSelectedPartyId(''); }}><option value="">ఎంచుకోండి</option>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    {needsParty && <>
      <label>{requiredType === 'customer' ? 'కస్టమర్' : 'సరఫరాదారు'}<input value={partyName} onChange={(event) => { setPartyName(event.target.value); setSelectedPartyId(''); }} maxLength={120} placeholder="ఖాతా పేరు" /></label>
      {candidates.length > 1 && <fieldset className="party-match-list"><legend>సరిపోలే ఖాతాలు — సరైనదాన్ని ఎంచుకోండి</legend>{candidates.map((party) => <label key={party.id}><input type="radio" name="voice-party-match" checked={activePartyId === party.id} onChange={() => setSelectedPartyId(party.id)} />{party.name}</label>)}</fieldset>}
      {candidates.length === 1 && !exactUnique && <label className="party-match-choice"><input type="radio" name="voice-party-match" checked={activePartyId === candidates[0]?.id} onChange={() => setSelectedPartyId(candidates[0]?.id ?? '')} />ఇది {candidates[0]?.name} ఖాతానా?</label>}
      {unresolvedParty && <div className="review-unresolved"><p>{candidates.length ? 'ఖాతాను ఖచ్చితంగా ఎంచుకోండి.' : 'ఈ పేరుతో ఖాతా దొరకలేదు. కొత్త ఖాతా కావాలా?'}</p>{partyName.trim() && <button type="button" onClick={() => void addParty()} disabled={busy}>“{partyName.trim()}” కొత్త ఖాతాగా జోడించండి</button>}</div>}
    </>}
    <label>మొత్తం (₹)<input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="ఉదా: 500.00" /></label>
    <label>వివరణ<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="ఐచ్ఛికం" /></label>
    <label>చెల్లింపు విధానం<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod | '')}><option value="">తెలియదు / ఎంచుకోండి</option>{Object.entries(methodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label>తేదీ, సమయం<input type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} /></label>
    {amount && <p className="review-amount">నమోదయ్యే మొత్తం: {(() => { try { return formatRupees(parseRupeesToPaise(amount)); } catch { return 'చెల్లని మొత్తం'; } })()}</p>}
    <p className="review-accounting-note">{kind === 'sale' ? 'కస్టమర్ బాకీకి ఒక్కసారి జమ అవుతుంది.' : kind === 'receipt' ? 'కస్టమర్ బాకీ నుంచి తగ్గుతుంది.' : kind === 'purchase' ? 'సరఫరాదారు బాకీకి ఒక్కసారి జమ అవుతుంది.' : kind === 'payment' ? 'సరఫరాదారు బాకీ నుంచి తగ్గుతుంది.' : kind === 'expense' ? 'ఖర్చుగా సేవ్ అవుతుంది; అమ్మకంగా లేదా పార్టీ బాకీగా లెక్కించదు.' : kind === 'cashSale' ? 'నగదు అమ్మకంగా సేవ్ అవుతుంది; కస్టమర్ బాకీని మార్చదు.' : ''}</p>
    {error && <p className="voice-error" role="alert">{error}</p>}
    <div className="review-actions"><button type="button" className="review-confirm" onClick={() => void confirm()} disabled={busy || unresolvedParty || !kind}>{busy ? 'నమోదు చేస్తున్నాం…' : 'నిర్ధారించి నమోదు చేయండి'}</button><button type="button" className="review-cancel" onClick={onCancel} disabled={busy}>రద్దు</button></div>
  </section>;
}

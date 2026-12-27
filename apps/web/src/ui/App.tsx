import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { balancePaise, formatRupees, parseRupeesToPaise, type EntryKind, type LedgerEntry, type PartyType } from '@voice-khata/domain';
import { database, ledgerRepository } from '../database';
import './correction.css';
import { VoiceRecorder, type VoiceIntent } from './VoiceRecorder';
import { VoiceTransactionReview, type VoiceEntryConfirmation } from './VoiceTransactionReview';
import { BusinessQueries } from './BusinessQueries';

const entryLabels: Record<EntryKind, string> = {
  sale: 'అమ్మకం / ఇచ్చిన సరుకు', receipt: 'వసూలు / తీసుకున్న డబ్బు',
  purchase: 'కొనుగోలు / తీసుకున్న సరుకు', payment: 'చెల్లింపు / ఇచ్చిన డబ్బు',
  cashSale: 'నగదు అమ్మకం', expense: 'ఖర్చు',
};

export function App() {
  const parties = useLiveQuery(() => database.parties.orderBy('name').toArray(), [], []);
  const entries = useLiveQuery(() => database.entries.orderBy('occurredAt').reverse().toArray(), [], []);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [partyName, setPartyName] = useState('');
  const [partyType, setPartyType] = useState<PartyType>('customer');
  const [entryKind, setEntryKind] = useState<EntryKind>('sale');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [correctionEntryId, setCorrectionEntryId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceProposal, setVoiceProposal] = useState<{ id: string; intent: VoiceIntent } | null>(null);
  const [voiceSuccess, setVoiceSuccess] = useState<{ text: string; speechText: string; state: 'muted' | 'loading' | 'speaking' | 'ready' | 'failed' } | null>(null);
  const [voiceMuted, setVoiceMuted] = useState(() => localStorage.getItem('voice-khata-voice-confirmations-muted') === 'true');
  const voiceMutedRef = useRef(voiceMuted);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speechRequestRef = useRef(false);
  const speechAbortRef = useRef<AbortController | null>(null);

  function releaseConfirmationAudio() {
    speechAbortRef.current?.abort();
    speechAbortRef.current = null;
    audioRef.current?.pause();
    if (audioRef.current) audioRef.current.src = '';
    audioRef.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
  }

  useEffect(() => () => {
    releaseConfirmationAudio();
  }, []);

  const visibleParties = parties ?? [];
  const visibleEntries = entries ?? [];
  const selectedParty = visibleParties.find((party) => party.id === selectedPartyId) ?? visibleParties[0];
  const partyEntries = useMemo(() => selectedParty ? visibleEntries.filter((entry) => entry.partyId === selectedParty.id) : [], [visibleEntries, selectedParty]);
  const generalEntries = useMemo(() => visibleEntries.filter((entry) => !entry.partyId), [visibleEntries]);
  const balance = selectedParty ? balancePaise(partyEntries, selectedParty.id) : 0;

  async function submitParty(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const party = await ledgerRepository.addParty({ name: partyName, type: partyType });
      setPartyName(''); setSelectedPartyId(party.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ఖాతా సృష్టించలేకపోయాం'); }
    finally { setBusy(false); }
  }

  async function submitEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const requiresParty = entryKind !== 'cashSale' && entryKind !== 'expense';
      if (requiresParty && !selectedParty) throw new Error('ముందుగా ఖాతాదారుని జోడించండి');
      const entryInput = { kind: entryKind, amountPaise: parseRupeesToPaise(amount), note };
      if (correctionEntryId) await ledgerRepository.correctEntry(correctionEntryId, entryInput);
      else await ledgerRepository.addEntry({ ...entryInput, ...(requiresParty ? { partyId: selectedParty?.id } : {}) });
      setAmount(''); setNote(''); setCorrectionEntryId('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'నమోదు చేయలేకపోయాం'); }
    finally { setBusy(false); }
  }

  async function confirmVoiceEntry(entry: VoiceEntryConfirmation) {
    const savedEntry = await ledgerRepository.addVoiceEntryOnce(entry.proposalId, {
      kind: entry.kind, amountPaise: entry.amountPaise, ...(entry.partyId ? { partyId: entry.partyId } : {}),
      note: entry.note, ...(entry.paymentMethod ? { paymentMethod: entry.paymentMethod } : {}), occurredAt: entry.occurredAt,
    });
    const party = savedEntry.partyId ? visibleParties.find((candidate) => candidate.id === savedEntry.partyId) : undefined;
    if (savedEntry.partyId) setSelectedPartyId(savedEntry.partyId);
    let savedBalance: number | null = null;
    if (savedEntry.partyId) {
      try { savedBalance = await ledgerRepository.balance(savedEntry.partyId); }
      catch { /* Keep the saved transaction confirmation available if a follow-up read fails. */ }
    }
    const amountText = formatRupees(savedEntry.amountPaise);
    const balanceText = savedBalance === null ? '' : formatRupees(savedBalance);
    const partyText = party?.name ?? 'ఖాతాదారు';
    const spokenText = savedEntry.kind === 'sale'
      ? `${partyText} గారికి ${amountText} క్రెడిట్ అమ్మకం నమోదు చేశాను.${balanceText ? ` మొత్తం బాకీ ఇప్పుడు ${balanceText}.` : ''}`
      : savedEntry.kind === 'receipt'
        ? `${partyText} గారి నుంచి ${amountText} వసూలు నమోదు చేశాను.${balanceText ? ` మిగిలిన బాకీ ${balanceText}.` : ''}`
        : savedEntry.kind === 'purchase'
          ? `${partyText} నుంచి ${amountText} రూపాయల కొనుగోలు నమోదు చేశాను.${balanceText ? ` మొత్తం చెల్లించాల్సినది ${balanceText}.` : ''}`
          : savedEntry.kind === 'payment'
            ? `${partyText} కు ${amountText} చెల్లింపు నమోదు చేశాను.${balanceText ? ` ఇంకా చెల్లించాల్సినది ${balanceText}.` : ''}`
            : savedEntry.kind === 'cashSale'
              ? `${amountText} నగదు అమ్మకం నమోదు చేశాను.`
              : `${amountText} ఖర్చు నమోదు చేశాను.`;
    releaseConfirmationAudio();
    setVoiceProposal(null);
    setVoiceSuccess({ text: `లావాదేవీ ఖాతాలో విజయవంతంగా నమోదైంది. ${spokenText}`, speechText: spokenText, state: voiceMutedRef.current ? 'muted' : 'loading' });
    if (!voiceMutedRef.current) void speakConfirmation(spokenText);
  }

  async function speakConfirmation(text: string) {
    if (voiceMutedRef.current || speechRequestRef.current) return;
    speechRequestRef.current = true;
    const controller = new AbortController();
    speechAbortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 45_000);
    setVoiceSuccess((current) => current ? { ...current, state: 'loading' } : current);
    try {
      const response = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, languageCode: 'te-IN' }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('speech_failed');
      if (!response.headers.get('content-type')?.startsWith('audio/')) throw new Error('speech_failed');
      const audioBlob = await response.blob();
      if (voiceMutedRef.current) return;
      const nextUrl = URL.createObjectURL(audioBlob);
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = nextUrl;
      const audio = new Audio(nextUrl);
      audioRef.current = audio;
      audio.onplay = () => setVoiceSuccess((current) => current ? { ...current, state: 'speaking' } : current);
      audio.onended = () => setVoiceSuccess((current) => current ? { ...current, state: 'ready' } : current);
      setVoiceSuccess((current) => current ? { ...current, state: 'ready' } : current);
      try { await audio.play(); }
      catch { /* The replay control remains available when autoplay is blocked. */ }
    } catch {
      setVoiceSuccess((current) => current ? { ...current, state: voiceMutedRef.current ? 'muted' : 'failed' } : current);
    } finally {
      window.clearTimeout(timeout);
      if (speechAbortRef.current === controller) speechAbortRef.current = null;
      speechRequestRef.current = false;
    }
  }

  function toggleVoiceMuted() {
    const muted = !voiceMutedRef.current;
    voiceMutedRef.current = muted;
    setVoiceMuted(muted);
    localStorage.setItem('voice-khata-voice-confirmations-muted', String(muted));
    if (muted) {
      audioRef.current?.pause();
      setVoiceSuccess((current) => current ? { ...current, state: 'muted' } : current);
    } else if (voiceSuccess) {
      void speakConfirmation(voiceSuccess.speechText);
    }
  }

  function replayVoiceConfirmation() {
    if (!voiceSuccess || voiceMutedRef.current) return;
    if (audioRef.current && audioUrlRef.current) {
      if (!audioRef.current.paused) return;
      audioRef.current.currentTime = 0;
      void audioRef.current.play().catch(() => setVoiceSuccess((current) => current ? { ...current, state: 'failed' } : current));
      return;
    }
    void speakConfirmation(voiceSuccess.speechText);
  }

  async function reverseEntry(id: string) {
    if (!window.confirm('ఈ నమోదును చరిత్రలో ఉంచి రద్దు నమోదు చేయాలా?')) return;
    setError('');
    try { await ledgerRepository.reverseEntry(id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'రద్దు చేయలేకపోయాం'); }
  }

  function startCorrection(entry: LedgerEntry) {
    setCorrectionEntryId(entry.id);
    setEntryKind(entry.kind);
    setAmount(`${Math.floor(entry.amountPaise / 100)}.${String(entry.amountPaise % 100).padStart(2, '0')}`);
    setNote(entry.note ?? '');
    setError('');
  }

  function cancelCorrection() {
    setCorrectionEntryId(''); setAmount(''); setNote(''); setError('');
  }

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand-mark" aria-hidden="true">ఖా</div>
      <div><p className="eyebrow">మీ దుకాణం · మీ ఖాతా</p><h1>వాయిస్ ఖాతా</h1></div>
      <span className="offline-badge"><span /> ఆఫ్‌లైన్‌లో సిద్ధం</span>
    </header>

    <section className="welcome-card">
      <div><p className="eyebrow light">రోజువారీ లెక్కలు</p><h2>ఖాతా స్పష్టంగా.<br />వ్యాపారం ప్రశాంతంగా.</h2><p>ఖాతాదారుల లావాదేవీలను సురక్షితంగా నమోదు చేయండి.</p></div>
      <div className="welcome-art" aria-hidden="true"><span>₹</span><i /><i /><i /></div>
    </section>

    <div className="content-grid">
      <section className="panel parties-panel">
        <div className="section-heading"><div><p className="eyebrow">మీ పరిచయాలు</p><h2>ఖాతాదారులు</h2></div><span className="count-pill">{visibleParties.length}</span></div>
        {visibleParties.length === 0 ? <p className="empty-copy">ఇంకా ఖాతాలు లేవు. మొదటి ఖాతాను జోడించండి.</p> : <div className="party-list">
          {visibleParties.map((party) => <button className={`party-row ${selectedParty?.id === party.id ? 'selected' : ''}`} key={party.id} onClick={() => setSelectedPartyId(party.id)}>
            <span className={`avatar ${party.type}`}>{party.name.slice(0, 1)}</span><span className="party-copy"><strong>{party.name}</strong><small>{party.type === 'customer' ? 'కస్టమర్' : 'సరఫరాదారు'}</small></span>
            <span className="party-balance">{formatRupees(balancePaise(visibleEntries, party.id))}</span>
          </button>)}
        </div>}
        <form className="add-party-form" onSubmit={submitParty}>
          <label htmlFor="party-name">కొత్త ఖాతా</label>
          <div className="inline-fields"><input id="party-name" value={partyName} onChange={(event) => setPartyName(event.target.value)} placeholder="పేరు నమోదు చేయండి" required maxLength={120} /><select aria-label="ఖాతా రకం" value={partyType} onChange={(event) => setPartyType(event.target.value as PartyType)}><option value="customer">కస్టమర్</option><option value="supplier">సరఫరాదారు</option></select></div>
          <button className="secondary-button" disabled={busy}>+ ఖాతా జోడించండి</button>
        </form>
      </section>

      <section className="panel ledger-panel">
        <div className="section-heading"><div><p className="eyebrow">లావాదేవీల నమోదు</p><h2>{selectedParty?.name ?? 'ఖాతా ఎంచుకోండి'}</h2></div></div>
        {selectedParty && <div className="balance-card"><div><span>{selectedParty.type === 'customer' ? 'కస్టమర్ ఇవ్వవలసినది' : 'మనం చెల్లించవలసినది'}</span><small>అన్ని నమోదుల ఆధారంగా</small></div><strong>{formatRupees(balance)}</strong></div>}
        <VoiceRecorder onIntent={(intent, proposalId) => { releaseConfirmationAudio(); setVoiceSuccess(null); setVoiceProposal(intent && proposalId ? { id: proposalId, intent } : null); }} />
        {voiceProposal && <VoiceTransactionReview key={voiceProposal.id} intent={voiceProposal.intent} proposalId={voiceProposal.id} parties={visibleParties} onConfirm={confirmVoiceEntry} onCancel={() => setVoiceProposal(null)} onAddParty={async (name, type) => {
          const party = await ledgerRepository.addParty({ name, type });
          setSelectedPartyId(party.id);
          return party;
        }} />}
        <div className="voice-confirmation-settings">
          <span>తెలుగు వాయిస్ ధృవీకరణ</span>
          <button type="button" aria-pressed={!voiceMuted} onClick={toggleVoiceMuted}>{voiceMuted ? 'వాయిస్ ఆఫ్' : 'వాయిస్ ఆన్'}</button>
        </div>
        {voiceSuccess && <div className="voice-success" role="status">
          <p>{voiceSuccess.text}</p>
          <small>{voiceSuccess.state === 'loading' ? 'వాయిస్ తయారవుతోంది…' : voiceSuccess.state === 'speaking' ? 'తెలుగు ధృవీకరణ వినిపిస్తోంది…' : voiceSuccess.state === 'failed' ? 'వాయిస్ అందుబాటులో లేదు. లావాదేవీ సేవ్ అయింది; వచన ధృవీకరణ పైన ఉంది.' : voiceSuccess.state === 'muted' ? 'వాయిస్ ఆఫ్‌లో ఉంది.' : 'తెలుగు వాయిస్ సిద్ధంగా ఉంది.'}</small>
          <button type="button" onClick={replayVoiceConfirmation} disabled={voiceMuted || voiceSuccess.state === 'loading'}>మళ్లీ వినండి</button>
        </div>}
        <form className="entry-form" onSubmit={submitEntry}>
          {correctionEntryId && <div className="correction-notice" role="status">ఈ నమోదుకు రద్దు మరియు కొత్త నమోదు ఒకేసారి చేర్చబడతాయి. <button type="button" onClick={cancelCorrection}>వద్దు</button></div>}
          <div className="form-row"><label>లావాదేవీ రకం<select value={entryKind} onChange={(event) => setEntryKind(event.target.value as EntryKind)}>{Object.entries(entryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label>మొత్తం (₹)<input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="ఉదా: 250.00" required /></label></div>
          <label>వివరాలు <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="ఐచ్ఛిక గమనిక" maxLength={500} /></label>
          <button className="primary-button" disabled={busy || !selectedParty}>{correctionEntryId ? 'సరిచేసి నమోదు చేయండి' : 'నమోదు చేయండి'} <span aria-hidden="true">↗</span></button>
        </form>
        {error && <p className="error-message" role="alert">{error}</p>}
        <div className="history-heading"><h3>ఇటీవలి లావాదేవీలు</h3><span>{partyEntries.length} నమోదులు</span></div>
        {partyEntries.length === 0 ? <p className="empty-copy history-empty">లావాదేవీలు ఇక్కడ కనిపిస్తాయి.</p> : <div className="ledger-list">
          {partyEntries.map((entry) => {
            const originalReversed = partyEntries.some((candidate) => candidate.reversalOf === entry.id);
            const positive = (entry.kind === 'sale' || entry.kind === 'purchase') !== Boolean(entry.reversalOf);
            return <article className={`ledger-row ${entry.reversalOf ? 'reversal' : ''}`} key={entry.id}>
              <span className="entry-icon">{entry.reversalOf ? '↶' : positive ? '＋' : '−'}</span>
              <div className="entry-copy"><strong>{entry.reversalOf ? 'రద్దు నమోదు' : entryLabels[entry.kind]}</strong><small>{new Date(entry.occurredAt).toLocaleString('te-IN', { dateStyle: 'medium', timeStyle: 'short' })}{entry.note ? ` · ${entry.note}` : ''}</small></div>
              <strong className={positive ? 'amount-positive' : 'amount-negative'}>{positive ? '+' : '−'}{formatRupees(entry.amountPaise)}</strong>
              {!entry.reversalOf && !originalReversed && <button className="reverse-button" onClick={() => void reverseEntry(entry.id)} aria-label={`${entryLabels[entry.kind]} రద్దు చేయి`}>రద్దు</button>}
              {!entry.reversalOf && !originalReversed && <button className="correct-button" onClick={() => startCorrection(entry)}>సరిచేయి</button>}
              {originalReversed && !entry.reversalOf && <span className="reversed-tag">రద్దయింది</span>}
            </article>;
          })}
        </div>}
        {generalEntries.length > 0 && <>
          <div className="history-heading"><h3>పార్టీ ఖాతాకు చెందని నమోదు</h3><span>{generalEntries.length} నమోదులు</span></div>
          <div className="ledger-list">{generalEntries.map((entry) => {
            const reversed = generalEntries.some((candidate) => candidate.reversalOf === entry.id);
            const positive = (entry.kind === 'cashSale') !== Boolean(entry.reversalOf);
            return <article className={`ledger-row ${entry.reversalOf ? 'reversal' : ''}`} key={entry.id}>
              <span className="entry-icon">{entry.reversalOf ? '↶' : positive ? '＋' : '−'}</span>
              <div className="entry-copy"><strong>{entry.reversalOf ? 'రద్దు నమోదు' : entryLabels[entry.kind]}</strong><small>{new Date(entry.occurredAt).toLocaleString('te-IN', { dateStyle: 'medium', timeStyle: 'short' })}{entry.note ? ` · ${entry.note}` : ''}</small></div>
              <strong className={positive ? 'amount-positive' : 'amount-negative'}>{positive ? '+' : '−'}{formatRupees(entry.amountPaise)}</strong>
              {!entry.reversalOf && !reversed && <button className="reverse-button" onClick={() => void reverseEntry(entry.id)}>రద్దు</button>}
            </article>;
          })}</div>
        </>}
      </section>
      <BusinessQueries muted={voiceMuted} />
    </div>
    <footer>మీ లెక్కలు ఈ పరికరంలో భద్రపరచబడతాయి · ఇంటర్నెట్ లేకుండానూ నమోదు చేయవచ్చు</footer>
  </main>;
}

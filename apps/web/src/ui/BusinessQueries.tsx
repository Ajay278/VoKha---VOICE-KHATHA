import { useEffect, useRef, useState } from 'react';
import { database } from '../database';
import { businessQueryIntentSchema, resolveBusinessQuery, type BusinessQueryAnswer, type BusinessQueryIntent } from '@voice-khata/domain/queries';
import type { Party } from '@voice-khata/domain';
import { VoiceRecorder } from './VoiceRecorder';
import './queries.css';

const suggestions = [
  'రమేష్ దగ్గర ఎంత బాకీ ఉంది?',
  'ఇవాళ అమ్మకాలు ఎంత?',
  'ఈ నెల ఖర్చులు ఎంత?',
  'ఎక్కువ బాకీ ఉన్న కస్టమర్లు ఎవరు?',
];

const queryLabels: Record<BusinessQueryIntent['type'], string> = {
  customer_balance: 'కస్టమర్ బాకీ', supplier_balance: 'సరఫరాదారు బాకీ',
  daily_sales: 'రోజువారీ అమ్మకాలు', date_sales: 'తేదీ అమ్మకాలు', monthly_sales: 'నెలవారీ అమ్మకాలు',
  daily_expenses: 'రోజువారీ ఖర్చులు', monthly_expenses: 'నెలవారీ ఖర్చులు',
  customer_last_payment: 'చివరి కస్టమర్ చెల్లింపు', top_debtors: 'ఎక్కువ బాకీ ఉన్న కస్టమర్లు',
  daily_cash_sales: 'నగదు అమ్మకాలు', unknown: 'ప్రశ్న అర్థం కాలేదు',
};

export function BusinessQueries({ muted }: { muted: boolean }) {
  const [question, setQuestion] = useState('');
  const [intent, setIntent] = useState<BusinessQueryIntent | null>(null);
  const [answer, setAnswer] = useState<BusinessQueryAnswer | null>(null);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [speechState, setSpeechState] = useState<'idle' | 'loading' | 'ready' | 'playing' | 'failed' | 'muted'>('idle');
  const mutedRef = useRef(muted);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const requestRef = useRef(false);

  useEffect(() => () => {
    audioRef.current?.pause();
    if (audioRef.current) audioRef.current.src = '';
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    if (muted) {
      audioRef.current?.pause();
      setSpeechState('muted');
    }
  }, [muted]);

  async function ask(rawQuestion = question) {
    const transcript = rawQuestion.trim();
    if (!transcript || busy) return;
    setQuestion(transcript);
    setBusy(true);
    setError('');
    setAnswer(null);
    setIntent(null);
    setSelectedPartyId('');
    setSpeechState('idle');
    audioRef.current?.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    audioRef.current = null;
    try {
      const response = await fetch('/api/voice/query-intent', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transcript }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error('ప్రశ్నను గుర్తించలేకపోయాం. ఇంటర్నెట్ లేదా సర్వర్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.');
      const candidate = typeof payload === 'object' && payload !== null ? (payload as { intent?: unknown }).intent : undefined;
      const parsed = businessQueryIntentSchema.safeParse(candidate);
      if (!parsed.success) throw new Error('ప్రశ్నకు సరైన ఉద్దేశం రాలేదు. మళ్లీ స్పష్టంగా అడగండి.');
      setIntent(parsed.data);
      const [parties, entries] = await Promise.all([database.parties.toArray(), database.entries.toArray()]);
      const resolved = resolveBusinessQuery(parsed.data, parties, entries, new Date());
      setAnswer(resolved);
      if (resolved.status === 'answered') {
        if (mutedRef.current) setSpeechState('muted');
        else void speakAnswer(resolved.text);
      }
    } catch (cause) {
      setError(cause instanceof TypeError ? 'నెట్‌వర్క్ కనెక్షన్ లేదు. ప్రశ్నను గుర్తించడానికి ఇంటర్నెట్ అవసరం.' : cause instanceof Error ? cause.message : 'ప్రశ్నకు సమాధానం ఇవ్వలేకపోయాం.');
    } finally {
      setBusy(false);
    }
  }

  async function resolveSelectedParty() {
    if (!intent || !selectedPartyId) return;
    const [parties, entries] = await Promise.all([database.parties.toArray(), database.entries.toArray()]);
    const resolved = resolveBusinessQuery(intent, parties, entries, new Date(), selectedPartyId);
    setAnswer(resolved);
    if (resolved.status === 'answered') {
      if (mutedRef.current) setSpeechState('muted');
      else void speakAnswer(resolved.text);
    }
  }

  async function speakAnswer(text: string) {
    if (mutedRef.current || requestRef.current) return;
    requestRef.current = true;
    setSpeechState('loading');
    try {
      const response = await fetch('/api/voice/speak', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, languageCode: 'te-IN' }),
      });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw new Error('speech unavailable');
      const url = URL.createObjectURL(await response.blob());
      if (mutedRef.current) { URL.revokeObjectURL(url); setSpeechState('muted'); return; }
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onplay = () => setSpeechState('playing');
      audio.onended = () => setSpeechState('ready');
      setSpeechState('ready');
      try { await audio.play(); } catch { /* The replay button remains available. */ }
    } catch {
      setSpeechState(mutedRef.current ? 'muted' : 'failed');
    } finally {
      requestRef.current = false;
    }
  }

  function replayAnswer() {
    if (!answer || mutedRef.current || requestRef.current) return;
    if (audioRef.current && audioUrlRef.current) {
      if (!audioRef.current.paused) return;
      audioRef.current.currentTime = 0;
      void audioRef.current.play().catch(() => setSpeechState('failed'));
      return;
    }
    void speakAnswer(answer.text);
  }

  return <section className="business-queries" aria-labelledby="queries-title">
    <div className="business-queries-heading"><div><p className="eyebrow">స్థానిక లెక్కల ఆధారంగా</p><h3 id="queries-title">వ్యాపార ప్రశ్నలు</h3></div><span>AI లెక్కలు చేయదు</span></div>
    <p className="business-queries-hint">మాట్లాడండి లేదా టైప్ చేయండి. సమాధానం మీ పరికరంలోని లెడ్జర్ నుంచి వస్తుంది.</p>
    <VoiceRecorder mode="transcription" onTranscript={(value) => setQuestion(value ?? '')} />
    <form className="business-query-form" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
      <label htmlFor="business-question">మీ ప్రశ్న<input id="business-question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={10_000} placeholder="ఉదా: రమేష్ దగ్గర ఎంత బాకీ ఉంది?" /></label>
      <button type="submit" disabled={busy || !question.trim()}>{busy ? 'లెక్కలు చూస్తున్నాం…' : 'సమాధానం చెప్పండి'}</button>
    </form>
    <div className="business-query-suggestions" aria-label="ఉదాహరణ ప్రశ్నలు">{suggestions.map((suggestion) => <button type="button" key={suggestion} onClick={() => setQuestion(suggestion)}>{suggestion}</button>)}</div>
    {error && <p className="business-query-error" role="alert">{error}</p>}
    {intent && <p className="business-query-intent" role="status">గుర్తించిన ప్రశ్న: {queryLabels[intent.type]}{intent.partyName ? ` · ${intent.partyName}` : ''}</p>}
    {answer && <div className="business-query-answer" role="status">
      <p lang="te">{answer.text}</p>
      {answer.status === 'choose_party' && answer.candidates && <fieldset className="query-party-options"><legend>సరైన ఖాతాను ఎంచుకోండి</legend>{answer.candidates.map((party: Party) => <label key={party.id}><input type="radio" name="query-party" checked={selectedPartyId === party.id} onChange={() => setSelectedPartyId(party.id)} />{party.name}</label>)}<button type="button" disabled={!selectedPartyId} onClick={() => void resolveSelectedParty()}>ఈ ఖాతాకు సమాధానం</button></fieldset>}
      {answer.status === 'answered' && <><small>{speechState === 'loading' ? 'తెలుగు వాయిస్ తయారవుతోంది…' : speechState === 'playing' ? 'సమాధానం వినిపిస్తోంది…' : speechState === 'failed' ? 'వాయిస్ అందుబాటులో లేదు; వచన సమాధానం పైన ఉంది.' : speechState === 'muted' ? 'వాయిస్ ఆఫ్‌లో ఉంది.' : ''}</small><button type="button" className="query-replay" disabled={muted || speechState === 'loading'} onClick={replayAnswer}>మళ్లీ వినండి</button></>}
    </div>}
  </section>;
}

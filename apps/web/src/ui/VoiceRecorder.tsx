import { useEffect, useRef, useState } from 'react';
import { voiceTranscriptResultSchema } from '@voice-khata/domain';
import { z } from 'zod';

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_RECORDING_MS = 25_000;
const RECORDING_MIME_PREFERENCES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

type ApiErrorBody = { code?: string; message?: string };
const intentSchema = z.object({
  kind: z.enum(['sale', 'receipt', 'purchase', 'payment', 'cashSale', 'expense']).nullable(),
  partyName: z.string().nullable(),
  amountPaise: z.number().int().positive().nullable(),
  note: z.string().nullable(),
  paymentMethod: z.enum(['credit', 'cash', 'upi', 'bank', 'card', 'other']).nullable(),
  occurredAt: z.string().datetime().nullable(),
  needsClarification: z.boolean(),
  clarification: z.string().nullable(),
}).strict();
const intentResponseSchema = z.object({ intent: intentSchema }).strict();
export type VoiceIntent = z.infer<typeof intentSchema>;

function audioExtension(mimeType: string): string {
  const normalized = mimeType.split(';', 1)[0]?.toLowerCase();
  if (normalized === 'audio/mp4' || normalized === 'video/mp4') return 'm4a';
  if (normalized === 'audio/ogg') return 'ogg';
  return 'webm';
}

function explainError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'మైక్రోఫోన్ అనుమతి ఇవ్వండి. బ్రౌజర్ సైట్ అనుమతులను చూడండి.';
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') return 'ఈ పరికరంలో మైక్రోఫోన్ కనిపించలేదు.';
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') return 'మైక్రోఫోన్‌ను ఇంకొక యాప్ ఉపయోగిస్తోంది.';
  }
  return 'రికార్డింగ్ ప్రారంభం కాలేదు. మైక్రోఫోన్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.';
}

function apiErrorMessage(status: number, body: ApiErrorBody): string {
  const intentRequest = body.code?.startsWith('intent_') ?? false;
  if (status === 413 || body.code === 'audio_too_large') return 'ఆడియో 4 MiB లోపు ఉండాలి. చిన్నగా రికార్డ్ చేయండి.';
  if (status === 415) return 'ఈ బ్రౌజర్ ఆడియో ఫార్మాట్‌కు మద్దతు లేదు. Chrome లేదా Safariలో మళ్లీ ప్రయత్నించండి.';
  if (status === 503 && (body.code === 'voice_not_configured' || body.code === 'intent_not_configured')) return 'సర్వర్‌లో Sarvam API key ఏర్పాటు చేయలేదు.';
  if (status === 503) return 'Sarvam సేవ ప్రస్తుతం బిజీగా ఉంది. కొద్దిసేపటి తర్వాత ప్రయత్నించండి.';
  if (status === 504) return intentRequest ? 'ఉద్దేశం గుర్తించే సమయం ముగిసింది. మళ్లీ ప్రయత్నించండి.' : 'ట్రాన్స్‌క్రిప్షన్ సమయం ముగిసింది. చిన్న రికార్డింగ్‌తో మళ్లీ ప్రయత్నించండి.';
  if (intentRequest && ['intent_empty_content', 'intent_invalid_json', 'intent_response_shape', 'intent_schema_mismatch', 'intent_response_not_json'].includes(body.code ?? '')) return 'AI నుంచి సరైన లావాదేవీ సూచన రాలేదు. ట్రాన్స్‌క్రిప్ట్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి. ఏ నమోదు కూడా సేవ్ కాలేదు.';
  if (status >= 500) return intentRequest ? 'లావాదేవీ ఉద్దేశం గుర్తించే సేవలో సమస్య వచ్చింది. మళ్లీ ప్రయత్నించండి.' : 'ట్రాన్స్‌క్రిప్షన్ సేవలో సమస్య వచ్చింది. కొద్దిసేపటి తర్వాత ప్రయత్నించండి.';
  return body.message ?? 'ట్రాన్స్‌క్రిప్షన్ అభ్యర్థనను పూర్తి చేయలేకపోయాం.';
}

function readApiErrorBody(payload: unknown): ApiErrorBody {
  if (typeof payload !== 'object' || payload === null) return {};
  const body = payload as Record<string, unknown>;
  return {
    code: typeof body.code === 'string' ? body.code : undefined,
    message: typeof body.message === 'string' ? body.message : undefined,
  };
}

export function VoiceRecorder({
  onIntent, onTranscript, mode = 'transaction',
}: {
  onIntent?: (intent: VoiceIntent | null, proposalId?: string) => void;
  onTranscript?: (transcript: string | null) => void;
  mode?: 'transaction' | 'transcription';
}) {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [transcript, setTranscript] = useState('');
  const [intentProcessing, setIntentProcessing] = useState(false);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const proposalIdRef = useRef<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function startRecording() {
    setError('');
    setTranscript('');
    onIntent?.(null);
    onTranscript?.(null);
    setAudio(null);
    proposalIdRef.current = null;
    if (!window.isSecureContext) {
      setError('మైక్రోఫోన్ కోసం HTTPS లేదా localhostలో యాప్ తెరవండి.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('ఈ బ్రౌజర్‌లో మైక్రోఫోన్ రికార్డింగ్ అందుబాటులో లేదు.');
      return;
    }

    const mimeType = RECORDING_MIME_PREFERENCES.find((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!mimeType) {
      setError('ఈ బ్రౌజర్ Sarvamకు మద్దతున్న ఆడియో ఫార్మాట్‌ను రికార్డ్ చేయలేకపోతోంది.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setError('రికార్డింగ్‌లో సమస్య వచ్చింది. మళ్లీ ప్రయత్నించండి.');
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.onstop = () => {
        if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        const clip = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType });
        chunksRef.current = [];
        setRecording(false);
        if (!clip.size) {
          setError('ఆడియో రికార్డ్ కాలేదు. ఇంకొంచెం సేపు మాట్లాడి మళ్లీ ప్రయత్నించండి.');
        } else if (clip.size > MAX_AUDIO_BYTES) {
          setError('ఆడియో 4 MiB దాటింది. మళ్లీ చిన్నగా రికార్డ్ చేయండి.');
        } else {
          proposalIdRef.current = crypto.randomUUID();
          setAudio(clip);
        }
      };
      recorder.start();
      setRecording(true);
      stopTimerRef.current = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, MAX_RECORDING_MS);
    } catch (cause) {
      setError(explainError(cause));
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  function stopRecording() {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  async function transcribe() {
    if (!audio || processing) return;
    setError('');
    setTranscript('');
    setProcessing(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      const form = new FormData();
      const mimeType = audio.type || 'audio/webm';
      form.append('audio', new File([audio], `voice.${audioExtension(mimeType)}`, { type: mimeType }));
      const response = await fetch('/api/voice/transcribe', { method: 'POST', body: form, signal: controller.signal });
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error('సర్వర్ నుంచి సరైన సమాధానం రాలేదు.');
      }
      if (!response.ok) {
        throw new Error(apiErrorMessage(response.status, readApiErrorBody(payload)));
      }
      const result = voiceTranscriptResultSchema.safeParse(payload);
      if (!result.success) throw new Error('సర్వర్ నుంచి సరైన ట్రాన్స్‌క్రిప్ట్ రాలేదు.');
      if (!result.data.transcript.trim()) throw new Error('మాటలు వినిపించలేదు. మళ్లీ రికార్డ్ చేయండి.');
      setTranscript(result.data.transcript);
      onTranscript?.(result.data.transcript);
      onIntent?.(null);
    } catch (cause) {
      if (controller.signal.aborted) setError('ట్రాన్స్‌క్రిప్షన్ సమయం ముగిసింది. మళ్లీ ప్రయత్నించండి.');
      else if (cause instanceof TypeError) setError('నెట్‌వర్క్ కనెక్షన్ లేదు. కనెక్షన్ వచ్చిన తర్వాత మళ్లీ ప్రయత్నించండి.');
      else setError(cause instanceof Error ? cause.message : 'ట్రాన్స్‌క్రిప్షన్ విఫలమైంది. మళ్లీ ప్రయత్నించండి.');
    } finally {
      clearTimeout(timeout);
      setProcessing(false);
    }
  }

  async function extractIntent() {
    if (!transcript || intentProcessing) return;
    onIntent?.(null);
    setError('');
    setIntentProcessing(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35_000);
    try {
      const response = await fetch('/api/voice/intent', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transcript }), signal: controller.signal,
      });
      let payload: unknown;
      try { payload = await response.json(); }
      catch { throw new Error('సర్వర్ నుంచి సరైన సమాధానం రాలేదు.'); }
      if (!response.ok) throw new Error(apiErrorMessage(response.status, readApiErrorBody(payload)));
      const parsed = intentResponseSchema.safeParse(payload);
      if (!parsed.success) throw new Error('సర్వర్ నుంచి సరైన ఉద్దేశం రాలేదు.');
      onIntent?.(parsed.data.intent, proposalIdRef.current ?? crypto.randomUUID());
    } catch (cause) {
      if (controller.signal.aborted) setError('ఉద్దేశం గుర్తించే సమయం ముగిసింది. మళ్లీ ప్రయత్నించండి.');
      else if (cause instanceof TypeError) setError('నెట్‌వర్క్ కనెక్షన్ లేదు. ఉద్దేశం గుర్తించడానికి ఇంటర్నెట్ అవసరం.');
      else setError(cause instanceof Error ? cause.message : 'ఉద్దేశం గుర్తించలేకపోయాం.');
    } finally {
      clearTimeout(timeout);
      setIntentProcessing(false);
    }
  }

  function clearRecording() {
    setAudio(null);
    proposalIdRef.current = null;
    setTranscript('');
    onIntent?.(null);
    onTranscript?.(null);
    setError('');
  }

  return <section className="voice-card" aria-labelledby={mode === 'transaction' ? 'voice-title' : 'query-voice-title'}>
    <div className="voice-heading"><div><p className="eyebrow">ఆన్‌లైన్ వాయిస్</p><h3 id={mode === 'transaction' ? 'voice-title' : 'query-voice-title'}>{mode === 'transaction' ? 'తెలుగులో చెప్పండి' : 'మీ వ్యాపారం గురించి అడగండి'}</h3></div><span className="voice-mic-mark" aria-hidden="true">మైక్</span></div>
    <p className="voice-hint">{mode === 'transaction' ? 'గరిష్ఠం 25 సెకన్లు. AI సూచనను మాత్రమే చూపిస్తాం; ఖాతాలో ఏమీ సేవ్ చేయం.' : 'గరిష్ఠం 25 సెకన్లు. ప్రశ్నను మాత్రమే గుర్తిస్తాం; లావాదేవీలను మార్చం.'}</p>
    <div className="voice-actions">
      {!recording ? <button className="voice-record-button" onClick={() => void startRecording()} disabled={processing}>
        <span aria-hidden="true">●</span>{mode === 'transaction' ? audio ? 'మళ్లీ రికార్డ్ చేయండి' : 'రికార్డింగ్ ప్రారంభించండి' : audio ? 'మళ్లీ ప్రశ్న రికార్డ్ చేయండి' : 'ప్రశ్న రికార్డింగ్ ప్రారంభించండి'}
      </button> : <button className="voice-stop-button" onClick={stopRecording}><span aria-hidden="true">■</span>{mode === 'transaction' ? ' రికార్డింగ్ ఆపండి' : ' ప్రశ్న రికార్డింగ్ ఆపండి'}</button>}
      {audio && !recording && <button className="voice-transcribe-button" onClick={() => void transcribe()} disabled={processing}>
        {processing ? 'వింటున్నాం…' : mode === 'transaction' ? 'ట్రాన్స్‌క్రిప్ట్ పొందండి' : 'ప్రశ్న ట్రాన్స్‌క్రిప్ట్ పొందండి'}
      </button>}
      {audio && !processing && <button className="voice-clear-button" onClick={clearRecording}>తొలగించు</button>}
    </div>
    <p className="voice-status" aria-live="polite">{recording ? 'రికార్డింగ్ జరుగుతోంది. 25 సెకన్ల తర్వాత ఆటోమేటిక్‌గా ఆగుతుంది.' : processing ? 'Sarvam నుంచి ట్రాన్స్‌క్రిప్ట్ తీసుకుంటున్నాం…' : audio ? 'రికార్డింగ్ సిద్ధంగా ఉంది.' : ''}</p>
    {error && <p className="voice-error" role="alert">{error}</p>}
    {transcript && <div className="transcript-result"><strong>మీరు చెప్పింది</strong><p lang="te">{transcript}</p>
      {mode === 'transaction' &&
      <button className="voice-transcribe-button" onClick={() => void extractIntent()} disabled={intentProcessing}>
        {intentProcessing ? 'ఉద్దేశం గుర్తిస్తున్నాం…' : 'లావాదేవీ ఉద్దేశం గుర్తించండి'}
      </button>}
    </div>}
  </section>;
}

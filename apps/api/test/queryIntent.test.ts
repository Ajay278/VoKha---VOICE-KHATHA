import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createSarvamBusinessQueryClassifier, SARVAM_QUERY_CHAT_URL } from '../src/queryIntent.js';

const customerQuery = {
  type: 'customer_balance', partyName: 'రమేష్', period: 'unspecified', date: null,
  requiresClarification: false, clarificationQuestion: null,
};

describe('Sarvam business query classifier', () => {
  it('returns only a strict query classification and sends no ledger data to Sarvam', async () => {
    let calledUrl = '';
    let calledHeaders: HeadersInit | undefined;
    let requestBody: Record<string, unknown> = {};
    const fetchMock: typeof fetch = async (input, init) => {
      calledUrl = String(input);
      calledHeaders = init?.headers;
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(customerQuery) } }] }), { status: 200 });
    };
    const result = await createSarvamBusinessQueryClassifier('server-only-test-key', fetchMock)('రమేష్ దగ్గర ఎంత బాకీ ఉంది?');
    expect(calledUrl).toBe(SARVAM_QUERY_CHAT_URL);
    expect(new Headers(calledHeaders).get('api-subscription-key')).toBe('server-only-test-key');
    expect(requestBody.model).toBe('sarvam-105b-conversations');
    expect(requestBody.response_format).toMatchObject({ type: 'json_schema' });
    expect(JSON.stringify(requestBody)).not.toContain('amountPaise');
    expect(JSON.stringify(requestBody)).not.toContain('partyId');
    expect(result).toEqual(customerQuery);
  });

  it('rejects financial values and malformed model output', async () => {
    const invalidOutput: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...customerQuery, amountPaise: 250000 }) } }] }), { status: 200 });
    await expect(createSarvamBusinessQueryClassifier('key', invalidOutput)('బాకీ ఎంత?'))
      .rejects.toMatchObject({ status: 502, code: 'query_intent_schema_mismatch' });
    const invalidJson: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '{bad' } }] }), { status: 200 });
    await expect(createSarvamBusinessQueryClassifier('key', invalidJson)('నిన్న అమ్మకం ఎంత?'))
      .rejects.toMatchObject({ status: 502, code: 'query_intent_invalid_json' });
    const emptyContent: typeof fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: null } }] }), { status: 200 });
    await expect(createSarvamBusinessQueryClassifier('key', emptyContent)('ఈ నెల అమ్మకాలు ఎంత?'))
      .rejects.toMatchObject({ status: 502, code: 'query_intent_empty_content' });
  });

  it('maps credentials, overload and timeout errors safely', async () => {
    const intent = { transcript: 'రమేష్ బాకీ?' };
    await expect(createSarvamBusinessQueryClassifier('')(intent.transcript))
      .rejects.toMatchObject({ status: 503, code: 'query_intent_not_configured' });
    const busyFetch: typeof fetch = async () => new Response('{}', { status: 429 });
    await expect(createSarvamBusinessQueryClassifier('key', busyFetch)(intent.transcript))
      .rejects.toMatchObject({ status: 503, code: 'query_intent_busy' });
    const timeoutFetch: typeof fetch = async () => { throw new DOMException('Timed out', 'TimeoutError'); };
    await expect(createSarvamBusinessQueryClassifier('key', timeoutFetch)(intent.transcript))
      .rejects.toMatchObject({ status: 504, code: 'query_intent_timeout' });
  });
});

describe('business query intent endpoint', () => {
  it('validates the transcript and returns only a classification', async () => {
    const extractBusinessQuery = vi.fn(async () => customerQuery);
    const app = createApp({ extractBusinessQuery });
    const response = await request(app).post('/api/voice/query-intent').send({ transcript: 'రమేష్ దగ్గర ఎంత బాకీ ఉంది?' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ intent: customerQuery });
    expect(extractBusinessQuery).toHaveBeenCalledOnce();
  });

  it('rejects invalid input and reports missing configuration', async () => {
    const app = createApp();
    expect((await request(app).post('/api/voice/query-intent').send({ transcript: '  ' })).status).toBe(400);
    const missingConfig = await request(app).post('/api/voice/query-intent').send({ transcript: 'ఇవాళ అమ్మకాలు ఎంత?' });
    expect(missingConfig.status).toBe(503);
    expect(missingConfig.body.code).toBe('query_intent_not_configured');
  });
});

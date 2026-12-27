import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../src/vercel.js';

describe('Vercel Express function export', () => {
  it('serves the health endpoint without starting a persistent listener or caching the response', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['cache-control']).toContain('no-store');
  });
});

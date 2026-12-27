import { expect, test } from '@playwright/test';

async function openReview(page: import('@playwright/test').Page, intent: Record<string, unknown>) {
  await page.route('**/api/voice/transcribe', (route) => route.fulfill({ json: { transcript: 'దుకాణం లావాదేవీ', languageCode: 'te-IN' } }));
  await page.route('**/api/voice/intent', (route) => route.fulfill({ json: { intent } }));
  await page.getByRole('button', { name: 'రికార్డింగ్ ప్రారంభించండి' }).click();
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'రికార్డింగ్ ఆపండి' }).click();
  await page.getByRole('button', { name: 'ట్రాన్స్‌క్రిప్ట్ పొందండి' }).click();
  await page.getByRole('button', { name: 'లావాదేవీ ఉద్దేశం గుర్తించండి' }).click();
  await expect(page.getByRole('heading', { name: 'లావాదేవీ సమీక్ష' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('voice-khata-test-reset')) {
      indexedDB.deleteDatabase('voice-khata');
      sessionStorage.setItem('voice-khata-test-reset', 'done');
    }
  });
  await page.goto('/');
});

test('creates a party and ledger entry that remains after reload', async ({ page }) => {
  await page.getByLabel('కొత్త ఖాతా').fill('రాము కిరాణా');
  await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  await page.getByLabel('మొత్తం (₹)').fill('250.50');
  await page.getByRole('button', { name: 'నమోదు చేయండి' }).click();
  await expect(page.getByText('రాము కిరాణా', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('+₹250.50')).toBeVisible();

  await page.reload();
  await expect(page.getByText('రాము కిరాణా', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('+₹250.50')).toBeVisible();
});

test('corrects an entry with an atomic reversal and replacement', async ({ page }) => {
  await page.getByLabel('కొత్త ఖాతా').fill('లక్ష్మి');
  await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  await page.getByLabel('మొత్తం (₹)').fill('80');
  await page.getByRole('button', { name: 'నమోదు చేయండి' }).click();
  await page.getByRole('button', { name: 'సరిచేయి' }).click();
  await page.getByLabel('మొత్తం (₹)').fill('100');
  await page.getByRole('button', { name: 'సరిచేసి నమోదు చేయండి' }).click();

  await expect(page.getByText('రద్దు నమోదు')).toBeVisible();
  await expect(page.getByText('రద్దయింది')).toBeVisible();
  await expect(page.locator('.balance-card')).toContainText('₹100.00');
});

test('writes locally while offline and preserves an entry plus its reversal', async ({ page, context }) => {
  await page.getByLabel('కొత్త ఖాతా').fill('సీతమ్మ');
  await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  await context.setOffline(true);
  await page.getByLabel('మొత్తం (₹)').fill('80');
  await page.getByRole('button', { name: 'నమోదు చేయండి' }).click();
  await expect(page.getByText('+₹80.00')).toBeVisible();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'అమ్మకం / ఇచ్చిన సరుకు రద్దు చేయి' }).click();
  await expect(page.getByText('రద్దు నమోదు')).toBeVisible();
  await expect(page.getByText('రద్దయింది')).toBeVisible();
  await expect(page.getByText('₹0.00').first()).toBeVisible();
});

test('loads the app shell again while offline after it has been cached', async ({ page, context }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'వాయిస్ ఖాతా' })).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'వాయిస్ ఖాతా' })).toBeVisible();
  await expect(page.getByLabel('కొత్త ఖాతా')).toBeVisible();
});

test('does not cache API responses in the service worker', async ({ page }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
    }
  });
  await page.route('**/api/health', (route) => route.fulfill({ json: { status: 'ok' }, headers: { 'cache-control': 'no-store' } }));
  const response = await page.evaluate(async () => (await fetch('/api/health')).json());
  expect(response).toEqual({ status: 'ok' });
  const cached = await page.evaluate(() => caches.open('voice-khata-shell-v1').then((cache) => cache.match('/api/health')));
  expect(cached).toBeUndefined();
});

test('reviews an intent, lets the user edit it, and saves only after explicit confirmation', async ({ page }) => {
  await page.getByLabel('కొత్త ఖాతా').fill('రాము');
  await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  let uploadContentType = '';
  await page.route('**/api/voice/transcribe', async (route) => {
    uploadContentType = route.request().headers()['content-type'] ?? '';
    await route.fulfill({ json: { transcript: 'రాము ఖాతాలో ఐదు వందలు', languageCode: 'te-IN' } });
  });
  await page.route('**/api/voice/intent', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ transcript: 'రాము ఖాతాలో ఐదు వందలు' });
    await route.fulfill({ json: { intent: { kind: 'sale', partyName: 'రాము', amountPaise: 50000, note: 'సరుకు', paymentMethod: 'credit', occurredAt: null, needsClarification: false, clarification: null } } });
  });

  await page.getByRole('button', { name: 'రికార్డింగ్ ప్రారంభించండి' }).click();
  await expect(page.getByText(/రికార్డింగ్ జరుగుతోంది/)).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'రికార్డింగ్ ఆపండి' }).click();
  await expect(page.getByRole('button', { name: 'ట్రాన్స్‌క్రిప్ట్ పొందండి' })).toBeVisible();
  await page.getByRole('button', { name: 'ట్రాన్స్‌క్రిప్ట్ పొందండి' }).click();

  await expect(page.getByText('రాము ఖాతాలో ఐదు వందలు')).toBeVisible();
  await page.getByRole('button', { name: 'లావాదేవీ ఉద్దేశం గుర్తించండి' }).click();
  await expect(page.getByRole('heading', { name: 'లావాదేవీ సమీక్ష' })).toBeVisible();
  await expect(page.getByText('ఇంకా సేవ్ కాలేదు')).toBeVisible();
  expect(uploadContentType).toContain('multipart/form-data');
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
  await page.getByLabel('మొత్తం (₹)').first().fill('575.25');
  await page.getByLabel('తేదీ, సమయం').fill('2026-12-01T10:30');
  const confirm = page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' });
  await confirm.dblclick();
  await expect(page.getByText('+₹575.25')).toBeVisible();
  await expect(page.getByText('లావాదేవీ ఖాతాలో విజయవంతంగా నమోదైంది.')).toBeVisible();
  await expect(page.getByText('1 నమోదులు')).toBeVisible();
  const storedEntry = await page.evaluate(() => new Promise<Record<string, unknown>>((resolve, reject) => {
    const open = indexedDB.open('voice-khata');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction('entries', 'readonly');
      const query = transaction.objectStore('entries').getAll();
      query.onsuccess = () => resolve(query.result[0] as Record<string, unknown>);
      query.onerror = () => reject(query.error);
    };
  }));
  expect(storedEntry.amountPaise).toBe(57525);
  expect(storedEntry.paymentMethod).toBe('credit');
  expect(storedEntry.occurredAt).toBe(new Date('2026-12-01T10:30').toISOString());
});

test('cancelling a voice review leaves the ledger unchanged', async ({ page }) => {
  await page.getByLabel('కొత్త ఖాతా').fill('రాము');
  await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  await page.route('**/api/voice/transcribe', (route) => route.fulfill({ json: { transcript: 'రాముకు ఐదు వందల అప్పు', languageCode: 'te-IN' } }));
  await page.route('**/api/voice/intent', (route) => route.fulfill({ json: { intent: { kind: 'sale', partyName: 'రాము', amountPaise: 50000, note: null, paymentMethod: 'credit', occurredAt: null, needsClarification: false, clarification: null } } }));
  await page.getByRole('button', { name: 'రికార్డింగ్ ప్రారంభించండి' }).click();
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'రికార్డింగ్ ఆపండి' }).click();
  await page.getByRole('button', { name: 'ట్రాన్స్‌క్రిప్ట్ పొందండి' }).click();
  await page.getByRole('button', { name: 'లావాదేవీ ఉద్దేశం గుర్తించండి' }).click();
  await expect(page.getByRole('heading', { name: 'లావాదేవీ సమీక్ష' })).toBeVisible();
  await page.getByRole('button', { name: 'రద్దు', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'లావాదేవీ సమీక్ష' })).toHaveCount(0);
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
});

test('requires a party match and explicit party choice when customer names are ambiguous', async ({ page }) => {
  for (let index = 0; index < 2; index += 1) {
    await page.getByLabel('కొత్త ఖాతా').fill('రాము');
    await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  }
  await openReview(page, { kind: 'sale', partyName: 'రాము', amountPaise: 9000, note: null, paymentMethod: 'credit', occurredAt: null, needsClarification: false, clarification: null });
  const confirm = page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' });
  await expect(confirm).toBeDisabled();
  await expect(page.getByText('సరిపోలే ఖాతాలు — సరైనదాన్ని ఎంచుకోండి')).toBeVisible();
  await page.locator('.party-match-list input[type="radio"]').first().check();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByText('+₹90.00')).toBeVisible();
  await expect(page.getByText('1 నమోదులు')).toBeVisible();
});

test('does not auto-create a missing customer and waits for explicit add and confirm actions', async ({ page }) => {
  await openReview(page, { kind: 'sale', partyName: 'సీత', amountPaise: 50000, note: null, paymentMethod: 'credit', occurredAt: null, needsClarification: false, clarification: null });
  const confirm = page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' });
  await expect(confirm).toBeDisabled();
  await expect(page.getByRole('button', { name: /కొత్త ఖాతాగా జోడించండి/ })).toBeVisible();
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
  await page.getByRole('button', { name: /కొత్త ఖాతాగా జోడించండి/ }).click();
  await expect(confirm).toBeEnabled();
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
  await confirm.click();
  await expect(page.getByText('+₹500.00')).toBeVisible();
});

test('asks before adding an unmatched supplier and saves a purchase to supplier balance', async ({ page }) => {
  await openReview(page, { kind: 'purchase', partyName: 'కొత్త సరఫరాదారు', amountPaise: 25000, note: 'బియ్యం', paymentMethod: 'credit', occurredAt: null, needsClarification: false, clarification: null });
  const confirm = page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' });
  await expect(confirm).toBeDisabled();
  await expect(page.getByRole('button', { name: /కొత్త ఖాతాగా జోడించండి/ })).toBeVisible();
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
  await page.getByRole('button', { name: /కొత్త ఖాతాగా జోడించండి/ }).click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByText('+₹250.00')).toBeVisible();
  await expect(page.locator('.balance-card')).toContainText('₹250.00');
});

test('saves an expense without treating it as a sale and blocks an invalid amount', async ({ page }) => {
  await openReview(page, { kind: 'expense', partyName: null, amountPaise: null, note: 'టీ ఖర్చు', paymentMethod: 'cash', occurredAt: null, needsClarification: true, clarification: 'ఖర్చు మొత్తాన్ని నమోదు చేయండి' });
  await expect(page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' })).toBeEnabled();
  await page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' }).click();
  await expect(page.getByRole('alert')).toContainText('సున్నా కంటే ఎక్కువ');
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
  await page.getByLabel('మొత్తం (₹)').first().fill('120.00');
  await page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' }).click();
  await expect(page.getByText('−₹120.00')).toBeVisible();
  await expect(page.locator('.ledger-row').filter({ hasText: '−₹120.00' }).getByText('ఖర్చు', { exact: true })).toBeVisible();
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
});

test('saves a cash sale without adding it to customer receivables', async ({ page }) => {
  await openReview(page, { kind: 'cashSale', partyName: null, amountPaise: 20000, note: 'బిస్కెట్లు', paymentMethod: 'cash', occurredAt: null, needsClarification: false, clarification: null });
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
  await page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' }).click();
  await expect(page.getByText('+₹200.00')).toBeVisible();
  await expect(page.locator('.ledger-row').filter({ hasText: '+₹200.00' }).getByText('నగదు అమ్మకం', { exact: true })).toBeVisible();
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
});

test('shows a transcription timeout without writing ledger data', async ({ page }) => {
  await page.route('**/api/voice/transcribe', async (route) => {
    await route.fulfill({ status: 504, json: { code: 'voice_timeout', message: 'Timed out.' } });
  });
  await page.getByRole('button', { name: 'రికార్డింగ్ ప్రారంభించండి' }).click();
  await expect(page.getByText(/రికార్డింగ్ జరుగుతోంది/)).toBeVisible();
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'రికార్డింగ్ ఆపండి' }).click();
  await page.getByRole('button', { name: 'ట్రాన్స్‌క్రిప్ట్ పొందండి' }).click();

  await expect(page.getByText('ట్రాన్స్‌క్రిప్షన్ సమయం ముగిసింది. చిన్న రికార్డింగ్‌తో మళ్లీ ప్రయత్నించండి.')).toBeVisible();
  await expect(page.getByText('0 నమోదులు')).toBeVisible();
});

test('keeps the confirmed ledger entry when Bulbul speech fails and never adds a duplicate', async ({ page }) => {
  let speakRequests = 0;
  await page.route('**/api/voice/speak', async (route) => {
    speakRequests += 1;
    await route.fulfill({ status: 502, json: { code: 'tts_provider_error', message: 'Speech unavailable.' } });
  });
  await openReview(page, { kind: 'cashSale', partyName: null, amountPaise: 32000, note: 'పాలు', paymentMethod: 'cash', occurredAt: null, needsClarification: false, clarification: null });
  await page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' }).click();

  await expect(page.getByText(/లావాదేవీ ఖాతాలో విజయవంతంగా నమోదైంది/)).toBeVisible();
  await expect(page.getByText(/లావాదేవీ సేవ్ అయింది/)).toBeVisible();
  await expect(page.getByText('1 నమోదులు')).toBeVisible();
  expect(speakRequests).toBe(1);
  const entryCount = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('voice-khata');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const query = open.result.transaction('entries', 'readonly').objectStore('entries').count();
      query.onsuccess = () => resolve(query.result);
      query.onerror = () => reject(query.error);
    };
  }));
  expect(entryCount).toBe(1);
});

test('mute prevents a speech request while preserving the saved text confirmation', async ({ page }) => {
  let speakRequests = 0;
  await page.route('**/api/voice/speak', async (route) => {
    speakRequests += 1;
    await route.fulfill({ status: 200, body: 'RIFF', contentType: 'audio/wav' });
  });
  await page.getByRole('button', { name: 'వాయిస్ ఆన్' }).click();
  await openReview(page, { kind: 'expense', partyName: null, amountPaise: 12500, note: 'టీ', paymentMethod: 'cash', occurredAt: null, needsClarification: false, clarification: null });
  await page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' }).click();

  await expect(page.getByText(/లావాదేవీ ఖాతాలో విజయవంతంగా నమోదైంది/)).toBeVisible();
  await expect(page.getByText('వాయిస్ ఆఫ్‌లో ఉంది.')).toBeVisible();
  expect(speakRequests).toBe(0);
});

test('plays and replays the Bulbul response after a confirmed transaction', async ({ page }) => {
  await page.evaluate(() => {
    const mediaPrototype = HTMLMediaElement.prototype;
    mediaPrototype.play = function play(this: HTMLMediaElement) {
      const testWindow = window as typeof window & { __voicePlayCalls?: number };
      testWindow.__voicePlayCalls = (testWindow.__voicePlayCalls ?? 0) + 1;
      queueMicrotask(() => this.dispatchEvent(new Event('play')));
      return Promise.resolve();
    };
  });
  await page.route('**/api/voice/speak', async (route) => {
    await route.fulfill({ status: 200, body: 'RIFF-wav-fixture', contentType: 'audio/wav' });
  });
  await openReview(page, { kind: 'cashSale', partyName: null, amountPaise: 6800, note: 'సబ్బు', paymentMethod: 'cash', occurredAt: null, needsClarification: false, clarification: null });
  await page.getByRole('button', { name: 'నిర్ధారించి నమోదు చేయండి' }).click();

  await expect(page.getByText('తెలుగు ధృవీకరణ వినిపిస్తోంది…')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __voicePlayCalls?: number }).__voicePlayCalls ?? 0)).toBe(1);
  await page.getByRole('button', { name: 'మళ్లీ వినండి' }).click();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __voicePlayCalls?: number }).__voicePlayCalls ?? 0)).toBe(2);
});

test('answers a business query from IndexedDB without creating or changing ledger entries', async ({ page }) => {
  await page.getByLabel('కొత్త ఖాతా').fill('రమేష్');
  await page.getByRole('button', { name: '+ ఖాతా జోడించండి' }).click();
  await page.getByLabel('మొత్తం (₹)').fill('250');
  await page.getByRole('button', { name: 'నమోదు చేయండి' }).click();
  await page.getByLabel('లావాదేవీ రకం').selectOption('receipt');
  await page.getByLabel('మొత్తం (₹)').fill('50');
  await page.getByRole('button', { name: 'నమోదు చేయండి' }).click();

  let queryRequest: Record<string, unknown> = {};
  await page.route('**/api/voice/query-intent', async (route) => {
    queryRequest = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ json: { intent: { type: 'customer_balance', partyName: 'రమేష్', period: 'unspecified', date: null, requiresClarification: false, clarificationQuestion: null } } });
  });
  await page.route('**/api/voice/speak', async (route) => {
    await route.fulfill({ status: 503, json: { code: 'tts_not_configured', message: 'Speech output is not configured.' } });
  });
  await page.getByLabel('మీ ప్రశ్న').fill('రమేష్ దగ్గర ఎంత బాకీ ఉంది?');
  await page.getByRole('button', { name: 'సమాధానం చెప్పండి' }).click();

  const answer = page.locator('.business-query-answer');
  await expect(answer).toContainText('₹200.00');
  expect(queryRequest).toEqual({ transcript: 'రమేష్ దగ్గర ఎంత బాకీ ఉంది?' });
  const entryCount = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('voice-khata');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const query = open.result.transaction('entries', 'readonly').objectStore('entries').count();
      query.onsuccess = () => resolve(query.result);
      query.onerror = () => reject(query.error);
    };
  }));
  expect(entryCount).toBe(2);
});

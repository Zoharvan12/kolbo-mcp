'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');
const KolboClient = require('../src/client');
const { insufficientCreditsResult } = require('../src/tools/_shared');

const refusal = () => Object.assign(new Error('Insufficient credits for image. Your balance is 1, minimum required: 2. [INSUFFICIENT_CREDITS]'), { code: 'INSUFFICIENT_CREDITS', data: { balance: 1, required: 2 } });
const plans = { credits: { total: 1 }, plans: [], credit_packs: [{ name: '1,000 credits', credits: 1000, price: 10, currency: 'usd' }] };

test('running out of credits is said on the card the app mounted, with one way out', async () => {
  // Apps mount the card the generate tool declares, not the one named in the result.
  const result = await insufficientCreditsResult({ get: async () => plans }, refusal());
  const card = mount();
  await card.input('generate_image', { prompt: 'a cat', model: 'nano-banana-2' });
  await card.deliver(result);
  await card.pass(60000);
  assert.equal(card.chip(), 'Out of credits');
  assert.doesNotMatch(card.html('stage'), /k-skel/);
  assert.match(card.text('stage'), /Your balance is 1, minimum required: 2\. Nothing was generated or charged\./);
  assert.doesNotMatch(card.text('stage'), /INSUFFICIENT|[{}[\]]/);
  assert.doesNotMatch(card.html('actions'), /Try Again|Stop/);
  await card.click('credits-btn');
  assert.deepEqual(card.links, [result.structuredContent.pack_url]);
  assert.equal(card.calls.length, 0);
});

test('without the plans data the button still opens a tagged Kolbo link', async () => {
  const card = mount();
  await card.deliver(await insufficientCreditsResult({ get: async () => { throw new Error('offline'); } }, refusal()));
  await card.click('credits-btn');
  assert.match(card.links[0], /^https:\/\/app\.kolbo\.ai\/pricing\?.*utm_/);
});

test('the no-commerce profile keeps its plain card: no prices, no links', async () => {
  const card = mount();
  const result = await insufficientCreditsResult({}, refusal(), { commerce: false });
  await card.deliver(result);
  assert.equal(card.chip(), 'Not enough credits');
  assert.equal(card.text('actions'), '', 'Try Again would only be refused again');
  assert.match(card.text('stage'), /more Kolbo credits than the account has left/);
  assert.doesNotMatch(card.html('actions') + card.html('stage'), /pricing|credits-btn/);
});

const PLANS = {
  success: true,
  credits: { total: 2 },
  plans: [],
  credit_packs: [
    { key: 'tiny', name: 'Tiny', credits: 5, price: 1, currency: 'usd' },
    { key: 'small', name: 'Small', credits: 50, price: 5, currency: 'usd' },
  ],
};

// The refusal goes through the real client, so a field the client drops fails here.
async function cardFor(t, refusal) {
  t.mock.method(global, 'fetch', async (url) => {
    const plans = String(url).endsWith('/v1/account/plans');
    return {
      ok: plans,
      status: plans ? 200 : 403,
      statusText: '',
      headers: { get: () => null },
      json: async () => (plans ? PLANS : { success: false, error: 'Not enough credits.', ...refusal }),
    };
  });
  const client = new KolboClient({ apiKey: 'test-key', apiBase: 'https://example.test/api' });
  const err = await client.post('/v1/example', {}).then(() => assert.fail('expected a refusal'), (e) => e);
  return insufficientCreditsResult(client, err);
}

test('the card knows the missing amount and leads with a pack that covers it', async (t) => {
  const card = await cardFor(t, { code: 'INSUFFICIENT_CREDITS', balance: 2, required: 8 });
  const sc = card.structuredContent;
  assert.equal(sc.balance, 2);
  assert.equal(sc.required, 8);
  assert.equal(sc.shortfall, 6);
  assert.equal(sc.recommended_pack.key, 'small');
  assert.equal(sc.recommended_pack.covers_shortfall, true);
});

test('the first gate only knows a minimum, so its number is not shown as the missing amount', async (t) => {
  const error = 'Insufficient credits for video. Your balance is 2, minimum required: 10. Top up at app.kolbo.ai to continue.';
  const card = await cardFor(t, { code: 'INSUFFICIENT_CREDITS', error, balance: 2, required: 10 });
  assert.equal(card.structuredContent.balance, 2);
  assert.equal(card.structuredContent.shortfall, undefined);
  assert.equal(card.structuredContent.recommended_pack, null);
  assert.match(card.structuredContent.error, /minimum required: 10/, 'the sentence itself still says it');
});

test('`available` counts as the balance, and a balance of 0 is kept', async (t) => {
  const card = await cardFor(t, { code: 'INSUFFICIENT_CREDITS', available: 0, required: 30 });
  assert.equal(card.structuredContent.balance, 0);
  assert.equal(card.structuredContent.shortfall, 30);
});

for (const code of ['SYNCI_INSUFFICIENT_CREDITS', 'STOCK_MUSIC_INSUFFICIENT_CREDITS']) {
  test(`${code} shows the card too`, async (t) => {
    const card = await cardFor(t, { code });
    assert.equal(card.structuredContent.widget, 'plans');
    assert.equal(card.structuredContent.shortfall, undefined);
  });
}

test('other refusals are not turned into the card', async (t) => {
  for (const code of [undefined, 'PROJECT_BUDGET_EXCEEDED', 'INSUFFICIENT_PERMISSION']) {
    assert.equal(await cardFor(t, { code, balance: 2, required: 8 }), null);
    t.mock.restoreAll();
  }
});

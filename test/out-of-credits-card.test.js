const test = require('node:test');
const assert = require('node:assert/strict');

const KolboClient = require('../src/client');
const { insufficientCreditsResult } = require('../src/tools/_shared');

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

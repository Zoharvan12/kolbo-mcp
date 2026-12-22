'use strict';
// What a user who runs out of credits is told, through the real client. kolbo-api refuses in
// two ways: a gate that only knows the least any job of this kind needs, and the real price.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const PACKS = [
  { key: 'l', name: '5,000 credits', credits: 5000, price: 45, currency: 'usd' },
  { key: 's', name: '1,000 credits', credits: 1000, price: 10, currency: 'usd' },
];
const PLANS = [{ key: 'plus', name: 'Plus', interval: 'month', credits: 2000, price: 19, currency: 'usd' }];

async function refused(t, data, plans = { credits: { total: 40 }, plans: PLANS, credit_packs: PACKS }) {
  const { call } = realServer(t, {
    'GET /v1/models': { models: [] },
    'POST /v1/generate/video': { status: 403, body: { success: false, error: 'Insufficient credits for video.', code: 'INSUFFICIENT_CREDITS', ...data } },
    'GET /v1/account/plans': () => { if (!plans) throw new Error('offline'); return plans; },
  });
  const result = await call('generate_video', { prompt: 'x', model: 'm' });
  t.mock.restoreAll();
  return { sc: result.structuredContent, text: json(result) };
}

test('the least any job needs is never passed off as what is missing', async (t) => {
  // Today only the sentence says that it is a minimum; the flag is for the day the API sends one.
  const sentence = { error: 'Insufficient credits for video. Your balance is 4, minimum required: 10. Top up at app.kolbo.ai to continue.' };
  for (const said of [sentence, { required_is_minimum: true }]) {
    const { sc, text } = await refused(t, { balance: 4, required: 10, ...said });
    for (const told of [sc, text]) {
      assert.equal(told.balance, 4);
      assert.equal(told.shortfall, undefined);
      assert.equal(told.required, undefined, 'the card works out a shortfall from this one');
      assert.equal(told.recommended_pack, null);
      assert.doesNotMatch(told._hint, /quickest fix/i);
      assert.match(told._hint, /not known/);
    }
    assert.equal(sc.credit_packs.length, 2, 'the packs are still on the card');
  }
});

test('the real price gives the exact shortfall and the smallest pack that covers it', async (t) => {
  // The generation routes name what is left `available`.
  for (const numbers of [{ available: 40, required: 2400 }, { balance: 40, required: 2400, required_is_minimum: false }]) {
    const { sc, text } = await refused(t, numbers);
    assert.equal(sc.shortfall, 2360);
    assert.equal(sc.required, 2400);
    assert.equal(sc.recommended_pack.key, 'l');
    assert.equal(sc.recommended_pack.covers_shortfall, true);
    assert.equal(text.recommended_pack.credits, 5000);
    assert.match(sc._hint, /quickest fix/);
  }
});

test('a pack that is too small is not recommended', async (t) => {
  const { sc, text } = await refused(t, { balance: 40, required: 9000, required_is_minimum: false });
  assert.equal(sc.shortfall, 8960);
  assert.equal(sc.recommended_pack, null);
  assert.equal(text.recommended_pack, null);
  assert.doesNotMatch(sc._hint, /quickest fix/i);
});

test('a refusal without any numbers still shows the balance and the packs', async (t) => {
  const { sc } = await refused(t, {});
  assert.equal(sc.balance, 40);
  assert.equal(sc.shortfall, undefined);
  assert.equal(sc.recommended_pack, null);
  assert.match(sc.pack_url, /category=one_time/);
});

test('the profile without prices names the reason in the card data too, not only in the text', async () => {
  const { insufficientCreditsResult } = require('../src/tools/_shared');
  const error = Object.assign(new Error('Insufficient credits for video. Your balance is 4, minimum required: 10.'), { code: 'INSUFFICIENT_CREDITS', data: { balance: 4, required: 10 } });
  const result = await insufficientCreditsResult({}, error, { commerce: false });
  assert.equal(result.structuredContent.code, 'INSUFFICIENT_CREDITS');
  assert.equal(json(result).code, 'INSUFFICIENT_CREDITS');
  assert.equal(result.structuredContent.required, undefined, 'only a minimum');
});

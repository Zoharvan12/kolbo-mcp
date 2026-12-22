'use strict';
// A set of prompts refused as a whole must look like the same refusal of a single one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const refused = (message, error_code, extra = {}) => ({ status: error_code === 'INSUFFICIENT_CREDITS' ? 402 : 400, body: { success: false, error: message, error_code, code: error_code, ...extra } });
const broke = refused('Insufficient credits for image generation.', 'INSUFFICIENT_CREDITS', { balance: 40, required: 900 });
const start = (t, image, opts) => realServer(t, {
  'POST /v1/generate/image': image,
  'GET /v1/models': { success: true, models: [] },
  'GET /v1/account/plans': { success: true, credits: { total: 40 }, plans: [], credit_packs: [{ name: '1,000 credits', credits: 1000, price: 10, currency: 'usd' }] },
}, opts);
const two = { prompts: ['a', 'b'], model: 'm' };

test('a set refused for lack of credits shows the top-up card, like a single request', async (t) => {
  const { call } = start(t, () => broke, { apps: true });
  const single = await call('generate_image', { prompt: 'a', model: 'm' });
  const set = await call('generate_image', two);
  assert.equal(set.structuredContent?.widget, 'plans');
  const { error, ...card } = set.structuredContent;
  assert.match(error, /Insufficient credits/);
  assert.deepEqual({ ...card, error: single.structuredContent.error }, single.structuredContent);
});

test('a text host gets the pricing link for a refused set', async (t) => {
  const { call } = start(t, () => broke);
  const out = json(await call('generate_image', two));
  assert.equal(out.code, 'INSUFFICIENT_CREDITS');
  assert.match(out.pricing_url, /^https:\/\/app\.kolbo\.ai\/pricing/);
});

test('when only one of the refusals is about credits, that one decides the card', async (t) => {
  const { call } = start(t, (body, n) => (n === 1 ? refused('Prompt is not allowed.', 'BAD_PROMPT') : broke), { apps: true });
  const { structuredContent } = await call('generate_image', two);
  assert.equal(structuredContent?.widget, 'plans');
  assert.match(structuredContent.error, /Insufficient credits/);
});

test('other refusals of a whole set stay a plain sentence', async (t) => {
  const { call } = start(t, () => refused('Prompt is not allowed.', 'BAD_PROMPT'), { apps: true });
  await assert.rejects(call('generate_image', two), /^Error: All 2 batch submissions failed: Prompt is not allowed\./);
});

test('a set of blank prompts says so and sends nothing', async (t) => {
  const { call, calls } = start(t, () => broke);
  await assert.rejects(call('generate_image', { prompts: ['  ', ''], model: 'm' }), /All prompts are empty/);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
});

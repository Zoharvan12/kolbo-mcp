'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');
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
  result.structuredContent.code = 'INSUFFICIENT_CREDITS';
  await card.deliver(result);
  assert.equal(card.chip(), 'Not enough credits');
  assert.equal(card.text('actions'), '', 'Try Again would only be refused again');
  assert.match(card.text('stage'), /more Kolbo credits than the account has left/);
  assert.doesNotMatch(card.html('actions') + card.html('stage'), /pricing|credits-btn/);
});

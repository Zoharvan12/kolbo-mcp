'use strict';
// An app that shows no cards must get everything it needs in the answer itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerFontTools } = require('../src/tools/fonts');
const { insufficientCreditsResult } = require('../src/tools/_shared');

const TICKET = 'A'.repeat(43);
const EXPIRES = '2026-12-22T10:00:00.000Z';
const FONT_URL = 'https://upload-api.kolbo.ai/api/v1/fonts/ticket-upload';
async function fontCard(options) {
  let handler;
  registerFontTools({ tool: (name, ...rest) => { if (name === 'font_upload_widget') handler = rest.at(-1); } },
    { post: async () => ({ data: { upload_url: FONT_URL, ticket: TICKET, expires_at: EXPIRES } }) }, options);
  return handler({});
}

test('the font upload tool gives an app without cards the address, the ticket and how to use them', async () => {
  const result = await fontCard({ allowLocalFiles: true });
  for (const told of [JSON.parse(result.content[0].text), result.structuredContent]) {
    assert.equal(told.widget, 'font-upload');
    assert.equal(told.upload_url, FONT_URL);
    assert.equal(told.token, TICKET);
    assert.equal(told.expires_at, EXPIRES);
    assert.equal(told.upload_page_url, 'https://upload-api.kolbo.ai/api/v1/fonts/upload-ui#ticket=' + TICKET);
    assert.match(told.how_to_upload, /curl -X POST .*Authorization: Bearer <token>.*file=@/);
    assert.match(told.instructions, /upload_font .*absolute path/);
    assert.match(told.instructions, /get_font_upload_status/);
    assert.match(told.instructions, /If no card appears/);
  }
  assert.doesNotMatch(JSON.stringify(await fontCard({})), /call upload_font/, 'a hosted server cannot read the file');
});

test('the font upload tool keeps its words on an app that shows cards', async () => {
  const result = await fontCard({ apps: true });
  const words = 'Choose a font in the upload card, then poll get_font_upload_status with the returned upload ID.';
  assert.equal(result.content[0].text, words);
  assert.equal(result.structuredContent.instructions, words, 'these apps give the assistant this object, not the text');
  assert.equal(result.structuredContent.token, TICKET);
});

const PLANS = { credits: { total: 4 }, current_plan: { name: 'Free' }, plans: [{ key: 'plus', name: 'Plus', price: 19, currency: 'usd', credits: 2000 }],
  credit_packs: [{ key: 's', name: '1,000 credits', credits: 1000, price: 10, currency: 'usd' }] };
const refusal = () => Object.assign(new Error('Insufficient credits'), { code: 'INSUFFICIENT_CREDITS', data: { balance: 4, required: 10 } });

test('out of credits in an app without cards: the prices, the links and what to say are in the text', async () => {
  const result = await insufficientCreditsResult({ get: async () => PLANS }, refusal());
  const text = JSON.parse(result.content[0].text);
  assert.deepEqual(text.credit_packs, PLANS.credit_packs);
  assert.deepEqual(text.plans, PLANS.plans);
  assert.equal(text.pack_url, result.structuredContent.pack_url);
  for (const hint of [text._hint, result.structuredContent._hint]) {
    assert.doesNotMatch(hint, /card is shown/);
    assert.match(hint, /does not show Kolbo cards.*prices.*pack_url.*pricing_url/);
    assert.match(hint, /nothing was charged/);
  }
  for (const key of ['error', 'code', 'balance', 'recommended_pack', 'pricing_url', '_hint']) assert.ok(key in text, key);
});

test('out of credits without live prices: only the link is offered', async () => {
  const result = await insufficientCreditsResult({ get: async () => { throw new Error('offline'); } }, refusal());
  const text = JSON.parse(result.content[0].text);
  assert.match(text._hint, /pricing_url/);
  assert.doesNotMatch(text._hint, /credit_packs/);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const quote = { status: true, data: { credits: 480, resolution: '1080p', supportedResolutions: ['1080p'], duration: 5, modelName: 'Seedance 2.5', previousRenders: [{ generationId: 'g1', status: 'completed', videoUrl: 'https://media.kolbo.ai/full.mp4' }] } };
const args = { operation: 'draft_quote', video_url: 'https://media.kolbo.ai/draft.mp4', resolution: '1080p' };
const ask = (options) => tools(fakeApi({ 'POST /v1/edit/video': quote }), options)('video_tools', args);

test('the card of a draft quote shows the price, not a job that never starts', async () => {
  const card = mount({});
  await card.input('video_tools', args);
  await card.deliver(await ask());
  await card.pass(6000);
  const stage = card.el('stage').innerHTML;
  assert.match(stage, /480 credits/);
  assert.match(stage, /1080p/);
  assert.equal(card.el('tool-title').textContent, 'Draft quote');
  assert.doesNotMatch(card.el('phase-chip').innerHTML + card.el('phase-chip').textContent, /Preparing/);
  assert.equal(card.calls.length, 0, 'there is nothing to poll');
});

test('the assistant keeps every field of the quote, next to the unchanged text', async () => {
  const out = await ask();
  assert.deepEqual(JSON.parse(out.content[0].text), quote);
  for (const [key, value] of Object.entries(quote.data)) assert.deepEqual(out.structuredContent[key], value, key);
});

test('a text host still gets plain text', async () => {
  const out = await ask({ apps: false });
  assert.equal(out.structuredContent, undefined);
});

'use strict';
// The canvas (grid class n1) writes the prompt and the chips over the tile. That is for a running job:
// a finished tile has its own label in the same corner. Layout was measured in Chrome at 375 and 800 px.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

async function grid(item) {
  const card = mount({ call: () => new Promise(() => {}) });
  await card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', kind: 'status', tool: 'get_generation_status', model: 'nano-banana-2', count: 1,
    items: [{ id: 'g1', title: 'a cat on a roof', ...item }] } });
  return /class="k-gen-grid ([^"]*)"/.exec(card.html('stage'))[1];
}

test('the label of one finished job does not lie under the name of the model', async () => {
  for (const item of [
    ...['png', 'mp4', 'mp3', 'glb'].map((ext) => ({ state: 'completed', url: 'https://media.kolbo.ai/a.' + ext })),
    { state: 'completed' }, { state: 'failed', error: 'Refused.' }, { state: 'cancelled' },
  ]) assert.equal(await grid(item), 'one', JSON.stringify(item));
});

test('one running job keeps the canvas with its prompt', async () => {
  assert.match(await grid({ state: 'processing' }), /^n1\b/);
});

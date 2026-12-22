'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

// A status check of running jobs: `types` is what the API calls them, undefined from an older server.
async function chips(types) {
  const items = types.map((type, i) => ({ id: 'g' + i, state: 'processing', ...(type ? { type } : {}) }));
  const card = mount({ call: () => new Promise(() => {}) });
  await card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', kind: 'status', tool: 'get_generation_status', model: 'Generations', count: items.length, items } });
  assert.equal(card.chip(), 'Generating');
  return card.text('chips');
}

test('a running job that is checked by id is called what it is', async () => {
  const kinds = {
    Video: ['video', 'video_from_image', 'video_from_video', 'elements', 'first_last_frame', 'lipsync', 'global_video_edit'],
    Audio: ['music', 'speech', 'sound', 'voice_change'],
    '3D': ['three_d'],
    Image: ['image', 'image_edit', 'global_image_edit'],
  };
  for (const [label, types] of Object.entries(kinds)) for (const type of types) assert.equal(await chips([type]), label, type);
  assert.equal(await chips(['video', 'lipsync']), '2 videos');
  assert.equal(await chips(['music', 'speech']), '2 tracks');
});

test('no media is named when it is not known, or not one', async () => {
  for (const types of [[undefined], ['transcription'], ['chat'], ['creative_director'], ['something_new'], ['video', 'music'], ['video', undefined]]) {
    assert.equal(await chips(types), types.length > 1 ? '2 items' : '', String(types));
  }
});

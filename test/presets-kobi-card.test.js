'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPresetTools } = require('../src/tools/presets');

const PRESETS = [
  { id: 'p1', name: 'Neon', category: 'style', type: 'image', description: 'd', thumbnail_url: 'https://media.kolbo.ai/a.webp' },
  { id: 'p2', name: 'Lofi', category: 'mood', type: 'music', thumbnail_url: 'https://media.kolbo.ai/b.webp', audio_url: 'https://media.kolbo.ai/b.mp3' },
];

async function list(args) {
  let handler;
  registerPresetTools({ tool(name, ...rest) { if (name === 'list_presets') handler = rest.at(-1); } }, { get: async () => ({ presets: PRESETS, count: 2 }) });
  const res = await handler(args);
  return { rows: JSON.parse(res.content[0].text).items, sc: res.structuredContent };
}

// F041: Kobi Code draws its card from the text alone, so without a picture in the
// text it can never show presets as anything but a plain list.
test('browsing presets carries the pictures and sound previews in the text, under the names the grid reads', async () => {
  const { rows, sc } = await list({});
  assert.equal(rows[0].thumbnail, 'https://media.kolbo.ai/a.webp');
  assert.equal(rows[1].media_type, 'audio');
  assert.equal(rows[1].preview_audio, 'https://media.kolbo.ai/b.mp3');
  // What was there stays, in the same order.
  assert.deepEqual(Object.keys(rows[0]).slice(0, 5), ['id', 'name', 'category', 'type', 'description']);
  assert.equal(sc.widget, 'media-grid', 'the name every other grid tool sends');
});

test('looking up one preset by name stays as short as it was', async () => {
  const { rows } = await list({ search: 'neon' });
  assert.deepEqual(rows, [{ id: 'p1', name: 'Neon', category: 'style', type: 'image', description: 'd' }]);
});

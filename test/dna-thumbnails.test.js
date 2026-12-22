'use strict';
// A Visual DNA has a 512px copy of its cover: small pictures use it, the full view keeps the sheet.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerVisualDnaTools } = require('../src/tools/visual_dna');
const { uiGenerating } = require('../src/tools/_shared');

const cdn = (name) => `https://media.kolbo.ai/${name}`;
const ROWS = [
  { id: 'd1', name: 'Mia', dna_type: 'character', sheet_url: cdn('sheet-4k.png'), thumbnail_url: cdn('still-4k.png'), thumbnail_small_url: cdn('still-512.webp'), images: [cdn('still-4k.png')] },
  { id: 'd2', name: 'New', dna_type: 'character', sheet_url: cdn('new-sheet.png'), thumbnail_url: cdn('new-still.png'), images: [] },
];
const WANT = [[cdn('still-512.webp'), cdn('sheet-4k.png')], [cdn('new-sheet.png'), cdn('new-sheet.png')]];
const client = { baseUrl: 'http://127.0.0.1:9/api', apiKey: 'fake-dna-thumbs', get: async () => ({ visual_dnas: ROWS, total: 2 }) };

test('Visual DNA list tiles load the small copy and open the sheet', async () => {
  let list;
  registerVisualDnaTools({ tool: (name, ...rest) => { if (name === 'list_visual_dnas') list = rest.at(-1); } }, client);
  const items = (await list({})).structuredContent.items;
  assert.deepEqual(items.map((i) => [i.thumbnail, i.url]), WANT);
});

test('the character on a generation card does the same', async () => {
  const card = await uiGenerating({ tool: 'generate_video', kind: 'video', client, prompt: 'x', gen: { generation_id: 'g1' }, settings: { visual_dna_ids: ['d1', 'd2'] } });
  const chips = card.structuredContent.visual_dnas;
  assert.deepEqual(chips.map((c) => [c.thumbnail, c.url]), WANT);
  assert.deepEqual(chips[0].images, [cdn('sheet-4k.png'), cdn('still-4k.png')], 'the full set stays');
});

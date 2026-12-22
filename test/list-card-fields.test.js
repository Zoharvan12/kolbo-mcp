'use strict';
// Card hosts give the assistant the card data and drop the text, so what it needs to choose a row
// has to be on the row, even though the grid does not draw it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer } = require('./support/real-server');

const long = 'x'.repeat(5000);
const row = async (t, routes, tool, args = {}) => {
  const { structuredContent } = await realServer(t, routes, { apps: true }).call(tool, args);
  return structuredContent.items;
};

test('a palette row carries its colors, ready to be sent back with one more', async (t) => {
  const colors = [{ hex: '#112233', name: 'Ink', role: 'dominant' }, { hex: '#445566', name: 'Slate', role: 'accent' }];
  const items = await row(t, { 'GET /v1/color-palettes': { success: true, pagination: { page: 1, pages: 1, total: 2 }, presets: [], color_palettes: [
    { id: 'a', name: 'Photo', colors, source_image_urls: ['https://x.test/src.png'], is_active: true, content_scope: 'personal' },
    { id: 'b', name: 'Plain', colors: [colors[0]], is_active: false, content_scope: 'personal' },
  ] } }, 'list_color_palettes');
  assert.deepEqual(items.map((it) => it.colors), [colors, [colors[0]]]);
  assert.deepEqual(items.map((it) => it.is_active), [true, false]);
});

test('a Visual DNA row says its folder, whether it has a voice, and what it is', async (t) => {
  const [dna, bare] = await row(t, { 'GET /v1/visual-dna': { success: true, total: 2, visual_dnas: [
    { id: 'd1', name: 'maya', dna_type: 'character', folder_id: 'f1', has_voice_reference: true, description: `Red hair. ${long}` },
    { id: 'd2', name: 'tokyo', dna_type: 'style', has_voice_reference: false },
  ] } }, 'list_visual_dnas');
  assert.equal(dna.folder_id, 'f1');
  assert.equal(dna.has_voice_reference, true);
  assert.match(dna.description, /^Red hair\./);
  assert.ok(dna.description.length <= 200, 'whole profiles are far too long for a list');
  assert.equal(bare.has_voice_reference, false);
});

test('a licensed track row says whether a WAV exists, and its tempo', async (t) => {
  const items = await row(t, { 'POST /v1/music-library/search': { success: true, total: 2, cleanAccess: true, tracks: [
    { id: 't1', title: 'One', artist: 'D', durationSeconds: 120, bpm: 96, hqAvailable: true }, { id: 't2', title: 'Two', artist: 'D', durationSeconds: 60 },
  ] } }, 'synci_search', { query: 'calm' });
  assert.deepEqual(items.map((it) => it.hq_available), [true, false]);
  assert.equal(items[0].bpm, 96);
});

test('a stock row carries its length and size', async (t) => {
  const [clip] = await row(t, { 'GET /v1/stock/search': { success: true, total: 1, hasMore: false, sources: [{ source: 'pexels' }], assets: [
    { source: 'pexels', sourceId: '1', mediaType: 'video', title: 'Beach', durationSeconds: 14.2, width: 3840, height: 2160, thumbnailUrl: 'https://x.test/t.jpg' },
  ] } }, 'search_stock_media', { query: 'beach' });
  assert.deepEqual([clip.duration_seconds, clip.width, clip.height], [14.2, 3840, 2160]);
});

test('two presets with one name can be told apart', async (t) => {
  const presets = { 'GET /v1/presets': { success: true, count: 2, presets: [
    { id: 'p1', type: 'image', name: 'Headless Sheet', category: 'Characters', description: `For a new picture. ${long}` },
    { id: 'p2', type: 'image_edit', name: 'Headless Sheet', category: 'Characters', description: 'For your own photo.' },
  ] } };
  const found = await row(t, presets, 'list_presets', { search: 'headless' });
  assert.deepEqual(found.map((it) => it.type), ['image', 'image_edit']);
  assert.match(found[0].description, /^For a new picture\./);
  assert.ok(found[0].description.length <= 200);
  const browsed = await row(t, presets, 'list_presets');
  assert.deepEqual(browsed.map((it) => it.type), ['image', 'image_edit']);
  assert.ok(browsed.every((it) => it.description === undefined), 'the whole catalog with descriptions is far too long');
});

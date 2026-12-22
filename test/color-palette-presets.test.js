'use strict';
// A Kolbo palette the user switched on in the app grades every generation, so the list has to show it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const colors = [{ hex: '#0A7E8C', name: 'teal', role: 'dominant' }, { hex: '#E8792B', name: 'orange', role: 'accent' }];
const mine = { id: 'p1', name: 'Mine', colors, source_image_urls: [], is_active: false, content_scope: 'personal' };
const preset = { id: 's1', name: 'Teal Orange', colors, source_image_urls: ['https://x.test/t.jpg'], is_active: true, content_scope: 'system' };
// Shape of kolbo-api sdk/controller.js listColorPalettes. Presets come back in full on every page.
const answer = (_b, _n, { query }) => {
  const page = Number(query.page) || 1;
  return { success: true, color_palettes: [{ ...mine, id: `p${page}` }], presets: [preset], pagination: { page, limit: 50, total: 73, pages: 2 } };
};
const route = 'GET /v1/color-palettes';

test('an active Kolbo palette is listed and named as the active one', async (t) => {
  const { call } = realServer(t, { [route]: answer });
  const result = await call('list_color_palettes', {});
  const out = json(result);
  assert.deepEqual(out.active_palette, { id: 's1', name: 'Teal Orange', scope: 'system' });
  assert.deepEqual(out.presets, [{ id: 's1', name: 'Teal Orange', colors: ['#0A7E8C', '#E8792B'], is_active: true }]);
  assert.equal(out.color_palettes.length, 1);
  const card = result.structuredContent;
  assert.deepEqual(card.active_palette, out.active_palette);
  const tile = card.items.find((i) => i.id === 's1');
  assert.equal(tile.title, 'Teal Orange (active)');
  assert.equal(tile.subtitle, 'Kolbo preset');
});

test('all of the user\'s palettes can be reached, and presets are not repeated', async (t) => {
  const { call, calls, tool } = realServer(t, { [route]: answer });
  tool('list_color_palettes').inputSchema.parse({ page: 2, limit: 100 });
  const first = (await call('list_color_palettes', { project_id: 'a b' })).structuredContent;
  assert.equal(first.page_tool, 'list_color_palettes');
  assert.equal(first.has_next, true);
  const second = await call(first.page_tool, first.next_args);
  assert.deepEqual(calls[1].query, { project_id: 'a b', page: '2' });
  assert.deepEqual(second.structuredContent.items.map((i) => i.id), ['p2']);
  assert.equal(second.structuredContent.next_args, undefined);
  assert.equal(json(second).presets, undefined);
  assert.equal(json(second).active_palette.id, 's1');
});

test('nothing active on this page does not claim that nothing is active', async (t) => {
  const none = { success: true, color_palettes: [mine], presets: [], pagination: { page: 1, limit: 50, total: 73, pages: 2 } };
  const out = json(await realServer(t, { [route]: none }).call('list_color_palettes', {}));
  assert.equal('active_palette' in out, false);
  const all = { ...none, pagination: { page: 1, limit: 50, total: 1, pages: 1 } };
  assert.equal(json(await realServer(t, { [route]: all }).call('list_color_palettes', {})).active_palette, null);
});

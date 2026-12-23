'use strict';
// Every stock sound group must be reachable from the text answer, in the order the API really sends.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const row = (key, label, group, order) => ({ _id: `${key}-${group}`, source: 'kolbo-ai', mediaType: 'sfx', key: group ? `${group}__${key}` : key, label, providerParam: key, paramType: group ? 'subcategory' : 'category', group, order_index: order });
// kolbo-api sorts by order_index, which restarts at 0 inside every group: sub-filters come first and mixed.
const rows = [];
for (let g = 0; g < 77; g++) {
  rows.push(row(`group-${g}`, `Group ${g}`, null, g));
  for (let i = 0; i < 8; i++) rows.push(row(`sub-${i}`, `Sub ${i}`, `group-${g}`, i));
}
rows.sort((a, b) => a.order_index - b.order_index);
const categories = { 'GET /v1/stock/categories': { success: true, categories: rows, count: rows.length } };

test('every sound group is in the first answer, with how to open one', async (t) => {
  const { call, calls } = realServer(t, categories);
  const out = json(await call('get_stock_categories', { source: 'kolbo-ai', mediaType: 'sfx' }));
  const keys = out.items.map((r) => r.key);
  for (let g = 0; g < 77; g++) assert.ok(keys.includes(`group-${g}`), `group-${g} is missing`);
  assert.equal(out.items[0].sub_filters, 8);
  assert.match(out.hint, /group/);
  assert.deepEqual(calls[0].query, { source: 'kolbo-ai', mediaType: 'sfx' });
});

test('group= lists the sub-filters of that group, by key or by name', async (t) => {
  const { call, calls } = realServer(t, categories);
  for (const group of ['group-70', 'Group 70']) {
    const out = json(await call('get_stock_categories', { source: 'kolbo-ai', group }));
    assert.equal(out.items.length, 8);
    assert.ok(out.items.every((r) => r.group === 'group-70' && r.paramType === 'subcategory'));
  }
  assert.deepEqual(calls[0].query, { source: 'kolbo-ai' });
});

test('two sources with the same key do not mix, and an unknown group says so', async (t) => {
  const other = { source: 'pixabay', mediaType: 'image', key: 'group-1', label: 'Group 1', providerParam: 'group-1', paramType: 'category', group: null };
  const { call } = realServer(t, { 'GET /v1/stock/categories': { success: true, categories: [other, ...rows], count: rows.length + 1 } });
  const all = json(await call('get_stock_categories', {}));
  assert.equal(all.items.find((r) => r.source === 'pixabay').sub_filters, undefined);
  const none = json(await call('get_stock_categories', { group: 'nope' }));
  assert.deepEqual(none.items, []);
  assert.match(none.hint, /without `group`/);
});

test('sources without groups stay as they were, and offset reaches the rest', async (t) => {
  const flat = Array.from({ length: 200 }, (_, i) => ({ source: 'pexels', mediaType: 'image', key: `k${i}`, label: `L${i}`, providerParam: `k${i}`, paramType: 'query', group: null }));
  const { call } = realServer(t, { 'GET /v1/stock/categories': { success: true, categories: flat, count: 200 } });
  const first = json(await call('get_stock_categories', { source: 'pexels' }));
  assert.equal(first.items[0].sub_filters, undefined);
  assert.equal(first.total, 200);
  const seen = first.items.map((r) => r.key);
  let next = first.next_offset;
  while (next !== undefined) {
    const page = json(await call('get_stock_categories', { source: 'pexels', offset: next }));
    seen.push(...page.items.map((r) => r.key));
    next = page.next_offset;
  }
  assert.deepEqual(seen, flat.map((r) => r.key));
});

test('a large search page says how to read the rows the text leaves out', async (t) => {
  const asset = (i) => ({ source: 'kolbo-ai', sourceId: `a${i}`, title: `Sound ${i}`, mediaType: 'sfx', downloadVariants: [] });
  const search = (_b, _n, { query }) => {
    const size = Number(query.perPage) || 24, page = Number(query.page) || 1;
    return { success: true, total: 400, hasMore: true, assets: Array.from({ length: size }, (_, i) => asset((page - 1) * size + i)) };
  };
  const { call } = realServer(t, { 'GET /v1/stock/search': search });
  const args = { source: 'kolbo-ai', mediaType: 'sfx', perPage: 80, page: 2 };
  const result = await call('search_stock_media', args);
  assert.equal(result.structuredContent.items.length, 80, 'the card keeps the whole page');
  const text = result.content[0].text;
  const [, perPage, page] = text.match(/perPage=(\d+) and page=(\d+)/);
  const rest = (await call('search_stock_media', { ...args, perPage: Number(perPage), page: Number(page) })).content[0].text;
  const lastShown = Number([...text.matchAll(/^\[kolbo-ai:a(\d+)\]/gm)].at(-1)[1]);
  assert.ok(rest.includes(`[kolbo-ai:a${lastShown + 1}]`), 'the named page starts at or before the first hidden row');
});

test('a stock collection keeps its name and kind in the text', async (t) => {
  // Shape of kolbo-api sdk/controller.js stockCollections.
  const pack = { id: 'col0', slug: 'trailer-hits', title: 'Trailer Hits', title_he: null, description: 'Big impacts', coverUrl: null, kind: 'pack', categoryKey: null, mediaType: 'sfx', order_index: 0 };
  const { call } = realServer(t, { 'GET /v1/stock/collections': { success: true, collections: [pack], count: 1 } });
  const [row] = json(await call('get_stock_collections', {})).items;
  assert.equal(row.title, 'Trailer Hits');
  assert.equal(row.kind, 'pack');
  assert.equal(row.id, 'col0');
});

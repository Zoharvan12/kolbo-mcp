'use strict';
// With every source searched, a page holds perPage rows of EACH source. The hint for the rows the text
// leaves out must lead to all of them.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer } = require('./support/real-server');

const SOURCES = ['pexels', 'pixabay', 'coverr'], EACH = 70;
// Paging as kolbo-api services/stock/index.js does it: perPage goes to every provider, then the lists are interleaved.
const search = (_body, _nth, { query }) => {
  const size = Number(query.perPage) || 24, page = Number(query.page) || 1;
  const asked = !query.source || query.source === 'all' ? SOURCES : [query.source];
  const lists = asked.map((source) => Array.from({ length: EACH }, (_, i) => ({ source, sourceId: `n${i + 1}`, mediaType: 'image', title: 'Beach' })).slice((page - 1) * size, page * size));
  const assets = [];
  for (let i = 0; i < size; i++) for (const list of lists) if (list[i]) assets.push(list[i]);
  return { success: true, assets, page, total: asked.length * EACH, hasMore: page * size < EACH, sources: asked.map((source) => ({ source, total: EACH })) };
};
const listed = (text) => [...text.matchAll(/^\[(\w+:n\d+)\]/gm)].map((m) => m[1]);

test('following the hint of an all-sources search reaches every result', async (t) => {
  const { call } = realServer(t, { 'GET /v1/stock/search': search });
  const read = async (args) => (await call('search_stock_media', { query: 'beach', ...args })).content[0].text;
  const first = await read({});
  assert.match(first, /and 42 more on this page that are not listed here/);
  assert.doesNotMatch(first, /page=\d/, 'no single page of an all-sources search holds the missing rows');
  const [, names, perPage] = first.match(/one source at a time \(([^)]+)\) with perPage=(\d+)/);
  const seen = new Set(listed(first));
  for (const source of names.split(', ')) {
    for (let page = 1; ; page++) {
      const rows = listed(await read({ source, perPage: Number(perPage), page }));
      if (!rows.length) break;
      rows.forEach((id) => seen.add(id));
    }
  }
  assert.equal(seen.size, SOURCES.length * EACH);
});

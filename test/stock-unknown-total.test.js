'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerStockLibraryTools } = require('../src/tools/stock_library');

async function search(answer) {
  let handler;
  registerStockLibraryTools({ tool: (name, ...rest) => { if (name === 'search_stock_media') handler = rest.at(-1); } }, { get: async () => answer });
  return (await handler({ query: 'rain', source: 'kolbo-ai' })).structuredContent;
}
const assets = Array.from({ length: 24 }, (_, i) => ({ source: 'kolbo-ai', sourceId: String(i), title: 'Rain ' + i, mediaType: 'sfx', previewUrl: 'https://media.kolbo.ai/r.mp3' }));

test('a search that goes on does not claim that the first page is all there is', async () => {
  const card = await search({ assets, hasMore: true });
  assert.equal(card.total, null);
  assert.equal(card.has_more, true);
  assert.equal((await search({ assets, total: null, hasMore: true })).total, null);
  assert.equal((await search({ assets, total: 90, hasMore: true })).total, 90);
});

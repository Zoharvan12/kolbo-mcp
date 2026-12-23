'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerMediaTools } = require('../src/tools/media');

function setup(reply) {
  const tools = {}, urls = [];
  registerMediaTools({ tool(name, description, schema, handler) { tools[name] = { description, schema, handler }; } }, {
    async get(url) { urls.push(url); return reply(new URL(url, 'https://example.test').searchParams); },
  });
  // Through the published schema, like a real call: an argument it does not list is dropped.
  const list = (args) => tools.list_media.handler(z.object(tools.list_media.schema).parse(args));
  return { tools, urls, list };
}
const row = (id) => ({ id, filename: id, media_type: 'image', url: `https://media.kolbo.ai/${id}.png` });

// F124: the API sends total_items -1 from page 2 on, meaning "use the count from page 1".
test('page two of the media list never reports a negative total', async () => {
  const { list } = setup((q) => q.get('page') === '2'
    ? { media: [row('b')], pagination: { page: 2, page_size: 50, total_items: -1, total_pages: 0, has_next: true, has_prev: true } }
    : { media: [row('a')], pagination: { page: 1, page_size: 50, total_items: 120, total_pages: 3, has_next: true, has_prev: false } });
  const two = await list({ page: 2 });
  assert.doesNotMatch(two.content[0].text, /-1\b/);
  const text = JSON.parse(two.content[0].text);
  assert.deepEqual(text.pagination, { page: 2, page_size: 50, total_items: null, total_pages: null, has_next: true, has_prev: true });
  assert.equal('total' in text, false);
  assert.equal(two.structuredContent.total, null);
  const one = JSON.parse((await list({})).content[0].text);
  assert.equal(one.total, 120);
  assert.equal(one.pagination.total_pages, 3);
});

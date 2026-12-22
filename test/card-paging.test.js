'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/card-dom');
const { registerMediaTools } = require('../src/tools/media');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { listWidgetHtml } = require('../src/apps/widgets/list');

/** The real list_media over a library of `size` items. */
function library(size) {
  let list;
  registerMediaTools({ tool(name, ...args) { if (name === 'list_media') list = args.at(-1); } }, {
    async get(url) {
      const q = new URL(url, 'https://example.test').searchParams;
      const page = Number(q.get('page') || 1), per = Number(q.get('page_size') || 50);
      const media = Array.from({ length: size }, (_, i) => ({ id: 'm' + (i + 1), filename: 'item-' + (i + 1), media_type: 'image', url: `https://media.kolbo.ai/${i + 1}.png` }))
        .slice((page - 1) * per, page * per);
      return { media, pagination: { page, page_size: per, total_items: size, has_next: page * per < size } };
    },
  });
  return list;
}
const range = (from, to, name) => Array.from({ length: to - from + 1 }, (_, i) => name(from + i));

async function openLibrary(size, args = {}) {
  const list = library(size);
  const card = mountCard(mediaGridWidgetHtml(), { callTool: (_, a) => list(a) });
  card.deliver(await list(args));
  return card;
}
const pageOf = (rows, per, page, tool) => ({
  structuredContent: { widget: tool === 'list_sessions' ? 'list' : 'media-grid', title: 'T', total: rows.length, items: rows.slice((page - 1) * per, page * per),
    page_tool: tool, next_args: page * per < rows.length ? { page: page + 1, limit: per } : undefined },
});
/** Arguments of every page the card asked for. */
const calls = (card) => card.sent.filter((s) => s.method === 'callTool').map((s) => JSON.stringify(s.args[1]));
async function next(card) { const moved = card.click(card.$('#page-next')); await card.settle(); return moved; }
/** Press Next to the end and return every name that was on screen. */
async function walk(card) {
  const seen = new Set(card.names());
  for (let i = 0; i < 60 && await next(card); i++) card.names().forEach((n) => seen.add(n));
  return seen;
}

test('Next shows every library item, also where a fetched page ends mid-screen', async () => {
  const seen = await walk(await openLibrary(120)); // default page_size 50, 12 tiles a view
  assert.deepEqual(range(1, 120, (n) => 'item-' + n).filter((n) => !seen.has(n)), []);
});

test('Next shows every row of a list', async () => {
  const rows = range(1, 47, (n) => ({ id: 's' + n, title: 'Session ' + n }));
  const card = mountCard(listWidgetHtml(), { callTool: async (tool, a) => pageOf(rows, a.limit, a.page, tool) });
  card.deliver(pageOf(rows, 20, 1, 'list_sessions'));
  const seen = await walk(card);
  assert.deepEqual(rows.map((r) => r.title).filter((n) => !seen.has(n)), []);
});

test('a library card opened on page 3 goes on to page 4, not back to the first item', async () => {
  const card = await openLibrary(60, { page: 3, page_size: 10 });
  assert.deepEqual(card.names(), range(21, 30, (n) => 'item-' + n));
  await next(card);
  assert.deepEqual(calls(card), ['{"page":4,"page_size":10}']);
  assert.ok(card.names().includes('item-31'), 'item-31 missing, got ' + card.names());
  const seen = await walk(card);
  assert.deepEqual(range(31, 60, (n) => 'item-' + n).filter((n) => !seen.has(n)), []);
  assert.ok(!seen.has('item-1'));
});

test('a small first page still grows in full batches', async () => {
  const card = await openLibrary(60, { page_size: 3 });
  await next(card);
  assert.equal(calls(card)[0], '{"page":1,"page_size":24}');
  assert.equal(card.names().length, 12);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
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
  structuredContent: { widget: /^list_(sessions|docs)$/.test(tool) ? 'list' : 'media-grid', title: 'T', total: rows.length, items: rows.slice((page - 1) * per, page * per),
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

// Next, Back, Next, Next while the page is still on its way.
for (const [name, html, tool, size] of [['grid', mediaGridWidgetHtml(), 'search_stock_media', 12], ['list', listWidgetHtml(), 'list_sessions', 8]]) {
  const rows = range(1, size * 6, (n) => ({ id: 'r' + n, title: 'Row ' + n, media_type: 'image' }));
  const slow = () => {
    const waiting = [];
    const card = mountCard(html, { callTool: (t, a) => new Promise((ok, no) => waiting.push({ ok: () => ok(pageOf(rows, size * 2, a.page, tool)), no })) });
    card.deliver(pageOf(rows, size * 2, 1, tool));
    return { card, waiting };
  };

  test(name + ': going Back while a page loads and pressing Next again loads it once', async () => {
    const { card, waiting } = slow();
    await next(card); // the second loaded view
    await next(card); // asks the server
    card.click(card.$('#page-prev'));
    await next(card);
    await next(card);
    assert.equal(waiting.length, 1, 'the same page was asked for twice');
    waiting[0].ok();
    await card.settle();
    const ids = Array.from(card.context.state.items, (i) => i.id);
    assert.equal(new Set(ids).size, ids.length, 'items appear twice');
    assert.equal(card.names()[0], 'Row ' + (size * 2 + 1));
  });

  test(name + ': a page that arrives after the user went Back does not move the view', async () => {
    const { card, waiting } = slow();
    await next(card); await next(card);
    card.click(card.$('#page-prev'));
    waiting[0].ok();
    await card.settle();
    assert.equal(card.names()[0], 'Row 1');
    assert.equal(card.context.state.items.length, size * 4);
  });

  test(name + ': Next works again after a page failed', async () => {
    const { card, waiting } = slow();
    await next(card); await next(card);
    waiting[0].no(new Error('host timeout'));
    await card.settle();
    await next(card);
    assert.equal(waiting.length, 2, 'Next stayed dead after a failure');
    waiting[1].ok();
    await card.settle();
    assert.equal(card.names()[0], 'Row ' + (size * 2 + 1));
  });
}

for (const [name, html, tool, fail] of [
  ['grid', mediaGridWidgetHtml(), 'list_voices', () => Promise.resolve({ isError: true, content: [{ type: 'text', text: 'boom' }] })],
  ['list', listWidgetHtml(), 'list_docs', () => Promise.reject(new Error('host timeout'))],
]) test(name + ': a page that fails to load says so on the card until the next try', async () => {
  const rows = range(1, 30, (n) => ({ id: 'r' + n, title: 'Row ' + n, media_type: 'image' }));
  let broken = true;
  const card = mountCard(html, { callTool: (t, a) => (broken ? fail() : Promise.resolve(pageOf(rows, 4, a.page, t))) });
  card.deliver(pageOf(rows, 4, 1, tool));
  assert.doesNotMatch(card.text(), /Could not load/);
  await next(card);
  assert.match(card.text(), /Could not load more\. Try again\./);
  assert.equal(card.$('#page-next').disabled, false);
  broken = false;
  await next(card);
  assert.doesNotMatch(card.text(), /Could not load/);
  assert.ok(card.names().includes('Row 5'));
});

const tiles = (from, to) => range(from, to, (n) => ({ id: 't' + n, title: 'Tile ' + n, media_type: 'image' }));
const chip = (card) => (card.$('#count-chip').style.display === 'none' ? null : card.$('#count-chip').textContent);

test('a stock search with more pages but no known total keeps Next alive', async () => {
  const card = mountCard(mediaGridWidgetHtml(), { callTool: async () => ({ structuredContent: { widget: 'media-grid', items: tiles(25, 30), total: 6, has_more: false, page: 2, page_tool: 'search_stock_media' } }) });
  // stock_library.js sends the loaded count when the API knows no total.
  card.deliver({ structuredContent: { widget: 'media-grid', title: 'Stock', items: tiles(1, 24), total: 24, has_more: true, page: 1, page_tool: 'search_stock_media', next_args: { query: 'rain', page: 2 } } });
  assert.equal(chip(card), null, '"24 results" above a list that goes on');
  assert.ok((await walk(card)).has('Tile 30'));
  assert.deepEqual(calls(card), ['{"query":"rain","page":2}']);
});

test('a total of 0 above real items is not shown', () => {
  const card = mountCard(mediaGridWidgetHtml());
  card.deliver({ structuredContent: { widget: 'media-grid', title: 'Stock', items: tiles(1, 24), total: 0, page_tool: 'search_stock_media' } });
  assert.equal(chip(card), null);
  card.deliver({ structuredContent: { widget: 'media-grid', title: 'Stock', items: tiles(1, 24), total: 30 } });
  assert.equal(chip(card), '30 results');
});

test('Next never asks a filtered tool for an unfiltered page', async () => {
  for (const [page_tool, page, total] of [['list_voices', 2, 70], ['search_stock_media', 1, 24]]) {
    const card = mountCard(mediaGridWidgetHtml(), { callTool: async () => ({ structuredContent: { widget: 'media-grid', items: tiles(100, 110) } }) });
    card.deliver({ structuredContent: { widget: 'media-grid', title: 'T', items: tiles(1, 22), total, page, page_tool } });
    const seen = await walk(card);
    assert.deepEqual(calls(card), []);
    assert.equal(seen.size, 22);
  }
});

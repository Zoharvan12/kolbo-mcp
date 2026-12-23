'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMediaTools } = require('../src/tools/media');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');

test('list_media preserves every row in large pages for text and widget consumers', async () => {
  let list;
  const calls = [];
  registerMediaTools({ tool(name, ...args) { if (name === 'list_media') list = args.at(-1); } }, {
    async get(url) {
      calls.push(url);
      const page = Number(new URL(url, 'https://example.test').searchParams.get('page') || 1);
      return {
        media: Array.from({ length: 200 }, (_, i) => ({
          id: String((page - 1) * 200 + i), filename: `asset-${i}`, media_type: 'image',
          url: `https://media.kolbo.ai/${'long-path/'.repeat(35)}${i}.png`, project_id: 'project',
        })),
        pagination: { page, page_size: 200, total_items: 400, total_pages: 2, has_next: page < 2 },
      };
    },
  });
  const seen = [];
  for (const page of [1, 2]) {
    const result = await list({ page, page_size: 200, project_id: 'project', category: 'ai' });
    const text = JSON.parse(result.content[0].text);
    assert.equal(text.count, 200);
    assert.equal(text._truncated?.omitted_from_this_page || 0, 0);
    assert.equal(result.structuredContent.items.length, 200);
    assert.equal(result.structuredContent.page_size, 200);
    assert.deepEqual(text.items.map(x => x.id), result.structuredContent.items.map(x => x.id));
    seen.push(...text.items.map(x => x.id));
  }
  assert.equal(new Set(seen).size, 400);
  assert.match(calls[1], /project_id=project/);
  assert.match(calls[1], /page=2/);
});

test('list_media filters by session, also on the following pages of the widget', async () => {
  let list, schema;
  const calls = [];
  registerMediaTools({ tool(name, ...args) { if (name === 'list_media') { list = args.at(-1); schema = args.at(-2); } } }, {
    async get(url) { calls.push(url); return { media: [], pagination: { page: 1, page_size: 50, total_items: 0, has_next: false } }; },
  });
  assert.ok(schema.session_id.isOptional());
  const result = await list({ session_id: '6b06e6e1979bb3d025c8132d' });
  assert.equal(calls[0], '/v1/media?session_id=6b06e6e1979bb3d025c8132d');
  assert.equal(result.structuredContent.query.session_id, '6b06e6e1979bb3d025c8132d');
  await list({});
  assert.equal(calls[1], '/v1/media');
});

test('widget reaches page three when later pages omit totals and stops on has_next false', async () => {
  let list;
  const SIZE = 60, PER = 24;
  registerMediaTools({ tool(name, ...args) { if (name === 'list_media') list = args.at(-1); } }, {
    async get(url) {
      const q = new URL(url, 'https://example.test').searchParams;
      const page = Number(q.get('page') || 1), per = Number(q.get('page_size') || 50);
      return {
        media: Array.from({ length: SIZE }, (_, i) => ({ id: String(i + 1), filename: `asset-${i + 1}`, media_type: 'image' })).slice((page - 1) * per, page * per),
        // Only page 1 knows the total; the rest report -1 (unknown) and lean on has_next.
        pagination: { page, page_size: per, total_items: page === 1 ? SIZE : -1, has_next: page * per < SIZE },
      };
    },
  });
  // The whole card runs; the views themselves are covered in test/card-paging.test.js.
  const card = mountCard(mediaGridWidgetHtml(), { callTool: (_, args) => list(args) });
  card.deliver(await list({ page: 1, page_size: PER }));
  const state = () => card.context.state;
  assert.equal(state().total, SIZE);

  for (const page of [2, 3]) {
    while (state().page < page) {
      assert.ok(card.click(card.$('#page-next')), 'Next is dead before page ' + page);
      await card.settle();
    }
    assert.equal(state().items.length, Math.min(SIZE, page * PER));
    // total_items: -1 on later pages must not overwrite the total page 1 gave us.
    assert.equal(state().total, SIZE);
  }

  // has_next:false on the last page retires the control instead of leaving a
  // Next that still looks like it has pages behind it.
  assert.equal(state().has_next, false);
  while (card.click(card.$('#page-next'))) await card.settle();
  assert.equal(card.did('callTool').length, 2, 'asked for a page past the end');
  assert.ok(card.names().includes('asset-60'));
});

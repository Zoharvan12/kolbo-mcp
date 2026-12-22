'use strict';
// The session list has no total. The card must not pass the size of one page off as one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { listWidgetHtml } = require('../src/apps/widgets/list');

const rows = (from, count) => Array.from({ length: count }, (_, i) => ({ id: 's' + (from + i), title: 'S' + (from + i) }));
const pages = { 2: { widget: 'list', items: rows(20, 20), total: null, next_args: { page: 3 } }, 3: { widget: 'list', items: rows(40, 7), total: null } };

test('a list without a total counts what is loaded and says there is more', async () => {
  const card = mountCard(listWidgetHtml(), { callTool: (_, args) => Promise.resolve({ structuredContent: pages[args.page] }) });
  card.deliver({ structuredContent: { widget: 'list', title: 'Sessions', items: rows(0, 20), total: null, page_tool: 'list_sessions', next_args: { page: 2 } } });
  const seen = [card.text('#count-chip')];
  for (let i = 0; i < 10; i++) {
    card.click(card.$('#page-next')); await card.settle();
    if (seen.at(-1) !== card.text('#count-chip')) seen.push(card.text('#count-chip'));
  }
  assert.deepEqual(seen, ['20+ items', '40+ items', '47 items']);
});

test('a known total, and a list that never mentions one, stay as they were', () => {
  const chip = (sc) => { const card = mountCard(listWidgetHtml()); card.deliver({ structuredContent: sc }); return card.text('#count-chip'); };
  assert.equal(chip({ widget: 'list', items: rows(0, 20), total: 120, page_tool: 'list_projects', next_args: { page: 2 } }), '120 items');
  assert.equal(chip({ widget: 'list', items: rows(0, 1) }), '1 item');
  assert.equal(chip({ sessions: [{ session_id: 'a', name: 'A' }, { session_id: 'b', name: 'B' }] }), '2 items');
  assert.equal(chip({ agents: [{ id: 'a', name: 'A' }], count: 1 }), '1 item');
});

test('a row never shows ids', () => {
  const card = mountCard(listWidgetHtml());
  const session = 'a'.repeat(24), project = 'b'.repeat(24);
  card.deliver({ structuredContent: { sessions: [{ session_id: session, name: 'Storm', types: ['image'], project_id: project, updated_at: '2026-12-20T10:00:00Z', output_count: 3 }] } });
  assert.equal(card.text('.k-audio-sub'), 'image · 2026-12-20 · 3 outputs');
  assert.doesNotMatch(card.text(), new RegExp(session + '|' + project));
});

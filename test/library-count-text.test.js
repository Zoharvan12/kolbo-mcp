'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');

test('R40: the library counts one result, several results and thousands in plain English', () => {
  const chip = (total) => {
    const card = mountCard(mediaGridWidgetHtml());
    card.deliver({ structuredContent: { widget: 'media-grid', title: 'Library', items: [{ id: 'm1', title: 'One', media_type: 'image' }], total } });
    return card.$('#count-chip');
  };
  assert.deepEqual([1, 30, 4321].map((n) => chip(n).textContent), ['1 result', '30 results', '4,321 results']);
  assert.equal(chip(null).style.display, 'none', 'an unknown total is not counted');
  const empty = mountCard(mediaGridWidgetHtml());
  empty.deliver({ structuredContent: { widget: 'media-grid', items: [], total: 0 } });
  assert.equal(empty.text('#count-chip'), '0 results');
});

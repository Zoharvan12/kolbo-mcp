'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/card-dom');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');

function grid(items, extra = {}) {
  const card = mountCard(mediaGridWidgetHtml());
  card.deliver({ structuredContent: { widget: 'media-grid', title: 'Stock', total: items.length, items, ...extra } });
  return card;
}

test('a priced or already bought stock result says so', () => {
  const sound = (id, badge) => ({ id, title: 'Rain ' + id, subtitle: 'Kolbo', media_type: 'audio', preview_audio: 'https://media.kolbo.ai/a.mp3', badge });
  const rows = grid([sound(1, '25 credits'), sound(2, 'Purchased'), sound(3)]).$$('.k-audio-row');
  assert.match(rows[0].textContent, /Rain 1.*25 credits/);
  assert.match(rows[1].textContent, /Rain 2.*Purchased/);
  assert.equal(rows[2].querySelector('.k-chip'), null);
  const tiles = grid([
    { id: 4, title: 'Storm', subtitle: 'pexels', media_type: 'video', badge: '<b>40 credits' },
    { id: 5, title: 'Fog', media_type: 'image', badge: 'Purchased' },
  ]).$$('.k-tile');
  assert.equal(tiles[0].querySelector('.k-tile-s').textContent, '<b>40 credits · pexels');
  assert.equal(tiles[1].querySelector('.k-tile-s').textContent, 'Purchased');
});

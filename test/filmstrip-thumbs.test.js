'use strict';
// The strip of little pictures under the full view: it must not fetch every original.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');

const at = (name) => 'https://media.kolbo.ai/' + name;
const strip = (card) => card.$('#peek-strip').children.map((b) => {
  const media = b.querySelector('img') || b.querySelector('video');
  return [media.tagName, media.getAttribute('src')];
});

test('the filmstrip shows the thumbnails that are already on the card', () => {
  const card = mountCard(mediaGridWidgetHtml());
  card.deliver({ structuredContent: { widget: 'media-grid', title: 'Library', total: 3, items: [
    { id: 1, title: 'A', media_type: 'image', thumbnail: at('a-small.webp'), url: at('a.png') },
    { id: 2, title: 'B', media_type: 'image', thumbnail: at('b-small.webp'), url: at('b.png') },
    { id: 3, title: 'C', media_type: 'video', thumbnail: at('c-small.webp'), url: at('c.mp4') },
  ] } });
  card.click(card.$$('[data-peek]')[1]);
  assert.deepEqual(strip(card), [['IMG', at('a-small.webp')], ['IMG', at('b-small.webp')], ['IMG', at('c-small.webp')]]);
  assert.ok(card.$('#peek-img').getAttribute('src') === at('b.png'), 'the big picture is still the original');
});

test('without a thumbnail the strip falls back to the file itself', () => {
  const card = mountCard(mediaGridWidgetHtml());
  card.context.openPeek(at('a.png'), 'image', 'A', { list: [
    { url: at('a.png'), kind: 'image', cap: 'A' }, { url: at('b.mp4'), kind: 'video', cap: 'B' }] });
  assert.deepEqual(strip(card), [['IMG', at('a.png')], ['VIDEO', at('b.mp4#t=0.1')]]);
});

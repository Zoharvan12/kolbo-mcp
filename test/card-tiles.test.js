'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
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

test('a 3D result opens its picture, and downloads the model', () => {
  const poster = 'https://media.kolbo.ai/robot.png', model = 'https://media.kolbo.ai/robot.glb', video = 'https://media.kolbo.ai/v.mp4';
  const card = grid([
    { id: 'r', title: 'Robot', media_type: '3d_model', thumbnail: poster, url: model },
    { id: 'v', title: 'Clip', media_type: 'video', thumbnail: poster + '?v', url: video },
  ]);
  const [robot, clip] = card.$$('[data-peek]');
  assert.equal(robot.getAttribute('data-peek'), poster);
  assert.equal(robot.getAttribute('data-peek-kind'), 'image');
  assert.equal(clip.getAttribute('data-peek'), video);
  // The tile's own button, then the one inside the lightbox.
  card.click(card.$('[data-dl]'));
  assert.ok(card.did('openLink')[0].endsWith(encodeURIComponent(model)));
  assert.equal(card.context.peekItem(robot).dl, model);
  assert.equal(card.context.peekItem(clip).dl, '');
});

test('a tile with a name always shows it, not only under the mouse', () => {
  const caps = grid([
    { id: 'm1', title: 'Neon Noir', media_type: 'image' },
    { id: 'm2', title: 'Pastel', subtitle: 'Shared', media_type: 'image' },
    { id: 'm3', subtitle: 'Only a note', media_type: 'image' },
  ]).$$('.k-tile-cap');
  assert.deepEqual(caps.map((c) => c.classList.contains('always')), [true, true, false]);
});

test('an item the user hid is marked in the library', () => {
  const items = [null, false, true].map((is_disliked, i) => ({ id: 'h' + i, title: 'photo ' + i, media_type: 'image', thumbnail: 'https://media.kolbo.ai/' + i + '.png', is_disliked }));
  const look = (query) => grid(items, { query }).$$('.k-tile').map((t) => [/Hidden/.test(t.textContent), t.querySelector('img').style.opacity || '1']);
  assert.deepEqual(look({}), [[false, '1'], [false, '1'], [true, '0.4']]);
  // A list of hidden items only: the label is enough, a wall of dim pictures helps nobody.
  assert.deepEqual(look({ disliked: true })[2], [true, '1']);
});

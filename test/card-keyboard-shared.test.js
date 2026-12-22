'use strict';
// Cards without a mouse: rows and previews can be reached with Tab and opened with Enter or
// Space, the full view takes the focus and gives it back, and page dots are big enough to hit.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { listWidgetHtml } = require('../src/apps/widgets/list');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { catalogWidgetHtml } = require('../src/apps/widgets/catalog');
const { KOLBO_CSS } = require('../src/apps/theme');

const pic = (n) => `https://media.kolbo.ai/${n}.png`;
function open(html, structuredContent) {
  const card = mountCard(html);
  const proto = Object.getPrototypeOf(card.$('.k-card'));
  proto.focus = function () { card.document.activeElement = this; };
  proto.click = function () { card.click(this); };
  card.deliver({ structuredContent });
  // A key press as the browser does it: the focused control, then the document.
  card.press = (node, key, more) => {
    let kept = true;
    card.context.onCardKey({ key, target: node, preventDefault() { kept = false; }, ...more });
    return !kept;
  };
  return card;
}
const reachable = (node) => node.tagName === 'BUTTON' || (node.getAttribute('role') === 'button' && node.getAttribute('tabindex') === '0');

test('a list row can be reached and picked from the keyboard, once', async () => {
  for (const key of ['Enter', ' ']) {
    const card = open(listWidgetHtml(), { widget: 'list', title: 'Projects', items: [{ id: 'p1', title: 'Summer', thumbnail: pic('p'), open_url: 'https://app.kolbo.ai/p1' }, { title: 'No id' }] });
    const [row, idle] = card.$$('.k-audio-meta');
    assert.ok(reachable(row), 'the row cannot be focused');
    assert.ok(!reachable(idle), 'a row that does nothing must not look like a button');
    assert.ok(card.press(row, key), 'the page scrolls instead');
    await card.settle();
    assert.equal(card.did('insertText').length, 1);
    // Open and the picture inside the row keep their own job.
    card.press(card.$('[data-open]'), key);
    assert.equal(card.did('insertText').length + card.did('openLink').length, 1, 'a real button is pressed by the browser, not by the card');
    card.press(row, key, { repeat: true });
    await card.settle();
    assert.equal(card.did('insertText').length, 1, 'holding the key repeats the click');
  }
});

test('a model can be picked, and the catalog opened, from the keyboard', async () => {
  const groups = [{ name: 'Image', models: [{ name: 'Nano Banana 2', identifier: 'nano-banana-2' }] }];
  const card = open(catalogWidgetHtml(), { widget: 'catalog', compact: true, groups });
  assert.ok(reachable(card.$('#expand')));
  card.press(card.$('#expand'), 'Enter');
  assert.ok(reachable(card.$('[data-m]')));
  card.press(card.$('[data-m]'), 'Enter');
  await card.settle();
  assert.equal(card.did('insertText').length, 1);
});

test('a preview opens from the keyboard; the full view takes the focus and gives it back', () => {
  const card = open(mediaGridWidgetHtml(), { widget: 'media-grid', items: [1, 2].map((n) => ({ id: n, title: 'Shot ' + n, media_type: 'image', thumbnail: pic(n), url: pic(n) })) });
  const shot = card.$$('[data-peek]')[1];
  assert.ok(reachable(shot), 'the preview cannot be focused');
  assert.equal(shot.getAttribute('aria-label'), 'View Shot 2');
  shot.focus();
  card.press(shot, 'Enter');
  const peek = card.$('#peek');
  assert.equal(peek.hidden, false);
  assert.equal(peek.getAttribute('role'), 'dialog');
  assert.equal(peek.getAttribute('aria-modal'), 'true');
  assert.equal(card.document.activeElement.id, 'peek-close');
  card.press(card.document.activeElement, 'Escape');
  assert.equal(peek.hidden, true);
  assert.equal(card.document.activeElement, shot, 'closing loses the place');
});

test('every play button on a tile has a name', () => {
  const card = open(mediaGridWidgetHtml(), { widget: 'media-grid', items: [{ id: 1, title: 'Clip', media_type: 'video', thumbnail: pic(1), url: 'https://media.kolbo.ai/v.mp4' }] });
  assert.equal(card.$('[data-video-play]').getAttribute('aria-label'), 'Play Clip');
});

test('page dots have a hit area of 24 px under a finger, and two dots never share a spot', () => {
  const [mouse, touch] = [KOLBO_CSS, KOLBO_CSS.split('@media (pointer: coarse) {')[1] || ''].map((css) => {
    const rule = (sel) => { const at = css.split(sel + ' {')[1]; assert.ok(at, 'no rule for ' + sel); return at.split('}')[0]; };
    const [, v, h] = /inset: -([\d.]+)px -([\d.]+)px/.exec(rule('.k-dot::after'));
    return { gap: +/gap: (?:\d+px )?(\d+)px/.exec(rule('.k-dots'))[1], width: 7 + 2 * h, height: 7 + 2 * v, side: 2 * h };
  });
  assert.match(KOLBO_CSS.split('.k-dot {')[1].split('}')[0], /position: relative; width: 7px; height: 7px/);
  for (const d of [mouse, touch]) assert.ok(d.side <= d.gap, 'two dots share a spot');
  assert.ok(mouse.height >= 24 && touch.height >= 24 && touch.width >= 24, JSON.stringify({ mouse, touch }));
});

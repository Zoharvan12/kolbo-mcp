'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');

const png = (n) => 'https://media.kolbo.ai/' + n + '.png';
const show = (o) => {
  const card = mountCard(widgetHtml(UI.generation));
  card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', kind: 'image', tool: 'generate_image', generation_id: 'g', ...o } });
  return card;
};
// A real button turns the key into a click itself; any other element gets the key event.
const press = (card, node, key) => {
  if (node.tagName === 'BUTTON') return card.click(node);
  node.click = () => card.click(node);
  let stopped = false;
  (card.$('#stage').listeners.keydown || []).forEach((f) => f({ key, target: node, preventDefault() { stopped = true; } }));
  return stopped;
};
const reachable = (n) => n.tagName === 'BUTTON' || (n.getAttribute('tabindex') === '0' && n.getAttribute('role') === 'button');

test('every result can be chosen and opened without a mouse', () => {
  const card = show({ urls: [png(1), png(2), png(3)] });
  const thumbs = () => card.$$('.k-thumb');
  assert.ok([card.$('#main-img'), ...thumbs()].every(reachable));
  assert.equal(thumbs()[1].getAttribute('aria-label'), 'Show result 2');
  press(card, thumbs()[1], 'Enter');
  assert.equal(card.$('#main-img').src, png(2));
  assert.deepEqual(thumbs().map((t) => t.getAttribute('aria-pressed')), ['false', 'true', 'false']);
  assert.ok(press(card, card.$('#main-img'), ' '), 'Space must not scroll the chat');
  assert.equal(card.$('#peek').hidden, false);
});

test('scenes and tiles can be opened without a mouse, and the choice keeps the focus', () => {
  const scenes = [1, 2].map((n) => ({ scene_number: n, title: 'Shot ' + n, image_urls: [png(n)] }));
  const director = show({ kind: 'scenes', tool: 'generate_creative_director', scenes });
  assert.ok([director.$('#scene-main'), ...director.$$('.k-thumb')].every(reachable));
  const Node = Object.getPrototypeOf(director.$('#stage'));
  const { focus } = Node;
  const focused = [];
  Node.focus = function (options) { focused.push([this.getAttribute('data-i'), options.preventScroll]); };
  try { director.click(director.$$('.k-thumb')[1]); } finally { Node.focus = focus; }
  assert.deepEqual(focused, [['1', true]]);
  const batch = show({ kind: 'scenes', batch: true, scenes });
  assert.equal(batch.$$('img.k-cell-fill').filter(reachable).length, 2);
  press(batch, batch.$$('img.k-cell-fill')[1], 'Enter');
  assert.equal(batch.$('#peek').hidden, false);
});

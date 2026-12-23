'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { catalogWidgetHtml } = require('../src/apps/widgets/catalog');

const group = (name, ids) => ({ name, models: ids.map((id) => ({ name: 'Model ' + id, identifier: id })) });
function catalog(extra) {
  const card = mountCard(catalogWidgetHtml());
  card.deliver({ structuredContent: {
    widget: 'catalog', title: 'Kolbo AI Models', total_available: 300,
    groups: [group('Image', ['a', 'b']), group('Video', ['c', 'd']), group('Music', ['e'])], ...extra,
  } });
  return card;
}
const rows = (card) => card.$$('[data-m]').map((r) => r.querySelector('.k-audio-title').textContent);

test('the model card never counts models', () => {
  for (const compact of [true, false]) assert.doesNotMatch(catalog({ compact }).text(), /\d|top picks|total/);
});

test('the open model card shows one kind at a time', () => {
  const card = catalog({ compact: false });
  assert.deepEqual(rows(card), ['Model a', 'Model b']);
  const video = card.$$('[data-g]').find((b) => b.textContent === 'Video');
  card.click(video);
  assert.deepEqual(rows(card), ['Model c', 'Model d']);
  assert.deepEqual(card.$$('[data-g]').map((b) => b.getAttribute('aria-pressed')), ['false', 'true', 'false']);
  card.click(card.$$('[data-m]')[1]);
  assert.deepEqual(card.did('insertText'), ['d'], 'a row picked the model of another kind');
});

test('Browse opens the model card and Collapse folds it back', () => {
  const card = catalog({ compact: true });
  const folded = card.$('#stage').innerHTML;
  assert.deepEqual(rows(card), []);
  assert.equal(card.$('#collapse').style.display, 'none');
  card.click(card.$('#expand'));
  assert.deepEqual(rows(card), ['Model a', 'Model b']);
  card.click(card.$('#collapse'));
  assert.equal(card.$('#stage').innerHTML, folded);
  assert.equal(card.$('#collapse').style.display, 'none');
});

test('a single kind needs no switch, only its name', () => {
  const card = catalog({ compact: false, groups: [group('Image', ['a'])] });
  assert.deepEqual(card.$$('[data-g]'), []);
  assert.match(card.text('#stage'), /Image.*Model a/);
});

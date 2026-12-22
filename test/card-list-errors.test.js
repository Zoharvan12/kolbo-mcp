'use strict';
// A library, voices, stock or model list that could not be loaded says why, like the other cards.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { catalogWidgetHtml } = require('../src/apps/widgets/catalog');

const text = (t, isError) => ({ isError, content: [{ type: 'text', text: t }] });
const cards = [
  ['library', mediaGridWidgetHtml(), { widget: 'media-grid', title: 'Voices', items: [{ id: 'v1', title: 'Kore', media_type: 'audio' }] }, /Kore/],
  ['models', catalogWidgetHtml(), { widget: 'catalog', title: 'AI Models', groups: [{ name: 'Image', models: [{ name: 'Nano Banana 2', identifier: 'n' }] }] }, /Nano Banana 2/],
];
for (const [name, html, good, shown] of cards) {
  const open = (result) => { const card = mountCard(html); card.deliver(result); return card; };

  test(`R38 ${name}: a refused call shows the reason, without its code`, () => {
    const card = open(text('You do not have access to <b>this project</b> [PROJECT_ACCESS_DENIED]', true));
    assert.equal(card.collapsed(), false, 'the card vanished');
    assert.equal(card.text('.k-error').trim(), 'You do not have access to <b>this project</b>');
    assert.equal(card.$('.k-error').querySelector('b'), null, 'error text was read as markup');
    assert.equal(card.$('#stage').classList.contains('k-empty'), false);
    assert.match(open({ isError: true, content: [] }).text('.k-error'), /Something went wrong\. Please ask again\./);
  });

  test(`R38 ${name}: a good result after an error or an empty one is still shown`, () => {
    for (const early of [text('boom', true), text('{"other":"data"}')]) {
      const card = open(early);
      card.deliver({ structuredContent: good });
      assert.equal(card.collapsed(), false, 'the card stayed hidden');
      assert.match(card.text('#stage'), shown);
      assert.equal(card.$('.k-error'), null);
    }
  });

  test(`R38 ${name}: a late error never wipes a card that is on screen, and other data still folds it away`, () => {
    const card = open({ structuredContent: good });
    card.deliver(text('timeout', true));
    assert.equal(card.collapsed(), false);
    assert.match(card.text('#stage'), shown);
    assert.equal(open(text('{"other":"data"}')).collapsed(), true);
  });
}

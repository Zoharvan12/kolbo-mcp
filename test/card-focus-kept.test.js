'use strict';
// Drawing a card part again removes the button that has the keyboard focus. The focus must go to
// the same button in the new drawing, or the user starts over at the top of the card.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { listWidgetHtml } = require('../src/apps/widgets/list');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { catalogWidgetHtml } = require('../src/apps/widgets/catalog');
const { reviewWidgetHtml } = require('../src/apps/widgets/review');

function open(html, structuredContent, host) {
  const card = mountCard(html, host);
  card.focused = 0;
  Object.getPrototypeOf(card.$('.k-card')).focus = function () { card.document.activeElement = this; card.focused++; };
  card.deliver({ structuredContent });
  /** Enter on a button that is reached with Tab. */
  card.enter = async (sel) => { card.document.activeElement = card.$(sel); card.click(card.$(sel)); await card.settle(); };
  // Nodes of an older drawing do not count: compare with what is on the card now.
  card.on = (sel) => assert.ok(card.document.activeElement === card.$(sel), 'the focus is not on ' + sel);
  return card;
}
const rows = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: 'r' + (from + i), title: 'Row ' + (from + i), media_type: 'image' }));

for (const [name, html, size, widget] of [['grid', mediaGridWidgetHtml(), 12, 'media-grid'], ['list', listWidgetHtml(), 8, 'list']]) {
  test('R34 ' + name + ': Next, Back and a page dot keep the focus', async () => {
    const card = open(html, { widget, title: 'T', items: rows(size * 3), total: size * 3 });
    await card.enter('#page-next');
    card.on('#page-next');
    await card.enter('[data-page="0"]');
    card.on('[data-page="0"]');
    await card.enter('[data-page="1"]');
    await card.enter('#page-next');
    assert.equal(card.$('#page-next').disabled, true, 'this is the last page');
    card.on('#page-prev');
    await card.enter('#page-prev');
    await card.enter('#page-prev');
    card.on('#page-next');
  });

  test('R34 ' + name + ': Next keeps the focus while a page is on its way, and asks only once', async () => {
    const waiting = [];
    const card = open(html, { widget, title: 'T', items: rows(size), page_tool: 'list_x', next_args: { page: 2 } },
      { callTool: () => new Promise((ok, no) => waiting.push({ ok, no })) });
    await card.enter('#page-next');
    card.on('#page-next');
    assert.equal(card.$('#page-next').getAttribute('aria-disabled'), 'true');
    await card.enter('#page-next');
    assert.equal(waiting.length, 1);
    waiting[0].no(new Error('host timeout')); await card.settle();
    card.on('#page-next');
    assert.equal(card.$('#page-next').getAttribute('aria-disabled'), null);
    await card.enter('#page-next');
    waiting[1].ok({ structuredContent: { widget, items: rows(size, size), page_tool: 'list_x', next_args: { page: 3 } } }); await card.settle();
    assert.equal(card.names()[0], 'Row ' + size);
    card.on('#page-next');
  });

  test('R34 ' + name + ': when the last page fits in the view and the pager goes, the focus moves to the last row', async () => {
    for (const items of [rows(1, 3), []]) {
      const card = open(html, { widget, title: 'T', items: rows(3), page_tool: 'list_x', next_args: { page: 2 } },
        { callTool: async () => ({ structuredContent: { widget, items } }) });
      await card.enter('#page-next');
      assert.equal(card.$('#page-next'), null);
      const last = card.$$('[data-i="' + (2 + items.length) + '"]').at(-1);
      let at = card.document.activeElement;
      while (at && at !== last) at = at.parentNode;
      assert.ok(at, 'the focus is not on the last row');
    }
  });
}

test('R34: the focus is never taken from the chat, or from nothing', async () => {
  let answer;
  const card = open(listWidgetHtml(), { widget: 'list', title: 'T', items: rows(8), page_tool: 'list_x', next_args: { page: 2 } },
    { callTool: () => new Promise((ok) => { answer = ok; }) });
  await card.enter('#page-next');
  card.document.hasFocus = () => false; // the user went on typing in the chat
  card.focused = 0;
  answer({ structuredContent: { widget: 'list', items: rows(8, 8) } }); await card.settle();
  assert.equal(card.names()[0], 'Row 8');
  assert.equal(card.focused, 0);
  const mouse = open(listWidgetHtml(), { widget: 'list', title: 'T', items: rows(20) });
  mouse.click(mouse.$('#page-next'));
  assert.equal(mouse.focused, 0);
});

test('R34 catalog: choosing a kind keeps the focus on it', async () => {
  const groups = ['Image', 'Video'].map((name) => ({ name, models: [{ name: name + ' model', identifier: name }] }));
  const card = open(catalogWidgetHtml(), { widget: 'catalog', groups });
  await card.enter('[data-g="1"]');
  assert.match(card.text('#stage'), /Video model/);
  card.on('[data-g="1"]');
});

test('R34 review: cuts, their pager and Resolve keep the focus', async () => {
  const cuts = Array.from({ length: 12 }, (_, i) => ({ id: 'a' + i, name: 'Cut ' + i, review_status: 'needs_review', versions: [{ url: 'https://media.kolbo.ai/' + i + '.png', media_type: 'image' }] }));
  const comments = [1, 2, 3].map((n) => ({ id: 'n' + n, body: 'Note ' + n, time_start: n }));
  const card = open(reviewWidgetHtml(), { widget: 'review', assets: cuts, comments }, { callTool: () => Promise.resolve({ structuredContent: { success: true, comments: [] } }) });
  // Resolved notes leave this list. The next note's Reply is a safe place: Enter held down on
  // another Resolve would close one note after the other.
  await card.enter('[data-res="n2"]');
  assert.doesNotMatch(card.text('#list'), /Note 2/);
  card.on('[data-reply="n3"]');
  await card.enter('[data-res="n3"]');
  card.on('[data-reply="n1"]');
  await card.enter('[data-f="all"]');
  await card.enter('[data-res="n1"]');
  card.on('[data-res="n1"]');
  await card.enter('[data-i="3"]');
  card.on('[data-i="3"]');
  await card.enter('#page-next');
  card.on('#page-prev');
});

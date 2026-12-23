'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { listWidgetHtml } = require('../src/apps/widgets/list');

const text = (t, isError) => ({ isError, content: [{ type: 'text', text: t }] });
const list = (result) => { const card = mountCard(listWidgetHtml()); if (result) card.deliver(result); return card; };

test('a failed list says what went wrong instead of loading forever', () => {
  for (const send of ['deliver', 'handshake']) {
    const card = list();
    const result = text('Kolbo API error 500: <b>try later</b>', true);
    card[send](send === 'deliver' ? result : { toolInfo: { result } });
    assert.doesNotMatch(card.text(), /Loading/);
    assert.equal(card.$('.k-error').textContent.trim(), 'Kolbo API error 500: <b>try later</b>');
    assert.equal(card.$('.k-error').querySelector('b'), null, 'error text was read as markup');
  }
});

test('a long error is cut, and an error without text still says something', () => {
  assert.ok(list(text('x'.repeat(5000), true)).text('.k-error').length < 320);
  assert.match(list({ isError: true, content: [] }).text('.k-error'), /Something went wrong/);
});

test('a plain sentence from a list that worked is shown quietly, not as an error', () => {
  const card = list(text('No projects found.'));
  assert.equal(card.$('.k-error'), null);
  assert.match(card.text('#stage'), /^No projects found\.$/);
});

test('a result that is not there yet leaves the card loading, and the real one still lands', () => {
  const rows = { structuredContent: { widget: 'list', title: 'Projects', items: [{ id: 'p', title: 'Falafel' }] } };
  for (const early of [{ content: [] }, text(''), text('boom', true), text('No projects found.')]) {
    const card = list(early);
    if (!early.isError && !(early.content[0] || {}).text) assert.match(card.text(), /Loading/);
    card.deliver(rows);
    assert.deepEqual(card.names(), ['Falafel']);
    assert.equal(card.$('#stage').classList.contains('k-empty'), false);
  }
});

test('a late message never wipes a list that is on screen', () => {
  const card = list({ structuredContent: { widget: 'list', title: 'Projects', items: [{ id: 'p', title: 'Falafel' }] } });
  card.deliver(text('timeout', true));
  assert.deepEqual(card.names(), ['Falafel']);
});

test('data the card cannot show folds it away', () => {
  assert.equal(list(text('{"something":"else"}')).collapsed(), true);
});

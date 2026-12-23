'use strict';
// On a phone the badge, the date and Open took the row and left a few letters of the name.
// Layout itself was measured in the gallery at 375 px.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { listWidgetHtml } = require('../src/apps/widgets/list');

test('X1: on a phone a project name gets two lines, and the date makes room for Open', () => {
  const html = listWidgetHtml();
  const phone = html.slice(html.indexOf('<body>')).match(/@media \(max-width: 520px\) \{([\s\S]*?)\n\}/);
  assert.ok(phone, 'the list has no phone rules');
  assert.match(phone[1], /\.k-audio-title \{[^}]*white-space: normal;[^}]*-webkit-line-clamp: 2;/);
  assert.match(phone[1], /\.k-row-date \{ display: none; \}/);
  const card = mountCard(html);
  card.deliver({ structuredContent: { widget: 'list', title: 'Projects', items: [
    { id: 'p', title: 'Falafel Campaign', badge: 'owner', meta: 'today', open_url: 'https://app.kolbo.ai/p' },
    { id: 's', title: 'Hero Sequence', meta: '1h ago' },
  ] } });
  assert.deepEqual(card.$$('.k-row-date').map((n) => n.textContent), ['today'], 'a row without Open has room for its date');
  assert.match(card.text(), /1h ago/);
});

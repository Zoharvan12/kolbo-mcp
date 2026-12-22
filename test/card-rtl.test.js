'use strict';
// Hebrew and Arabic: every piece of text a person wrote picks its own direction. Without
// it the card lays a mixed sentence out left to right, and its parts swap places.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mount, html, flush } = require('./card-host');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { listWidgetHtml } = require('../src/apps/widgets/list');
const { KOLBO_CSS } = require('../src/apps/theme');

const HE = 'שלום, זה מבחן של Kolbo 3.0 (גרסה חדשה)!';
const auto = (card, sel) => {
  const nodes = card.$$(sel);
  assert.ok(nodes.length, sel + ' is not on the card');
  for (const n of nodes) assert.equal(n.getAttribute('dir'), 'auto', sel);
};

test('names and notes in a grid read in their own direction', () => {
  const card = mountCard(mediaGridWidgetHtml());
  card.deliver({ structuredContent: { widget: 'media-grid', title: HE, items: [
    { id: 1, title: HE, subtitle: HE, media_type: 'image', thumbnail: 'https://media.kolbo.ai/a.png', url: 'https://media.kolbo.ai/a.png' },
    { id: 2, title: HE, subtitle: HE, media_type: 'audio', preview_audio: 'https://media.kolbo.ai/a.mp3' },
  ] } });
  for (const sel of ['.k-title', '.k-tile-t', '.k-tile-s', '.k-audio-title', '.k-audio-sub']) auto(card, sel);
  card.click(card.$('[data-peek]'));
  auto(card, '.k-peek-cap');
});

test('names and notes in a list read in their own direction', () => {
  const card = mountCard(listWidgetHtml());
  card.deliver({ structuredContent: { widget: 'list', title: 'Projects', items: [{ id: 1, title: HE, subtitle: HE }] } });
  for (const sel of ['.k-audio-title', '.k-audio-sub']) auto(card, sel);
});

test('each line of a transcript and of a review note picks its own direction', async () => {
  assert.match(KOLBO_CSS, /\.k-prompt, \.k-caption \{ unicode-bidi: plaintext; text-align: start; \}/);
  const tr = mount('transcript');
  tr.deliver({ widget: 'transcript', phase: 'completed', text: HE + '\n\nHello <b>' });
  assert.ok(tr.html('stage').includes(`<div dir="auto">${HE}</div><div dir="auto"><br></div><div dir="auto">Hello &lt;b&gt;</div>`), tr.html('stage'));

  const w = mount('review');
  const person = { name: 'Dana' };
  w.window.kolbo.callTool = () => Promise.resolve({ structuredContent: { success: true, comments: [] } });
  w.window.__onResult({ structuredContent: { widget: 'review',
    asset: { id: 'a', name: HE, review_status: 'needs_review', current_version_index: 0,
      versions: [{ label: 'v1', url: 'https://media.kolbo.ai/a.mp4', media_type: 'video' }] },
    comments: [
      { id: 'c1', body: HE, author: person, voice_memo: { transcript: HE } },
      { id: 'c2', parent_note_id: 'c1', body: HE, author: person },
    ] } });
  await flush();
  const list = w.html('list');
  assert.match(list, /class="rv-nb"><div dir="auto">שלום/);
  assert.match(list, /class="rv-reply"><b dir="auto">[^<]*<\/b> <span dir="auto">שלום/);
  assert.match(list, /Voice note: <span dir="auto">שלום/);
  for (const tag of [/<span class="k-title" id="title" dir="auto">/, /<textarea id="ta" dir="auto"/, /id="pin" dir="auto"/, /class="rv-name" dir="auto"/]) {
    assert.match(html('review'), tag);
  }
});

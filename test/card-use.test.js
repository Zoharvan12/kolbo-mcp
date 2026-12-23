'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { listWidgetHtml } = require('../src/apps/widgets/list');
const { catalogWidgetHtml } = require('../src/apps/widgets/catalog');

const HOSTS = {
  'a host without insert-text': { insertText: () => Promise.reject(new Error('Method not found: ui/insert-text')) },
  'a host that never answers insert-text': { insertText: () => new Promise(() => {}) },
};
const NEITHER = { insertText: () => new Promise(() => {}), sendMessage: () => Promise.reject(new Error('unsupported')) };

const voices = { widget: 'media-grid', title: 'Voices', items: [{ id: 'he1', title: 'Or', media_type: 'audio', preview_audio: 'https://media.kolbo.ai/or.mp3' }] };
const boards = { widget: 'media-grid', title: 'Moodboards', items: [{ id: 'mb1', title: 'Neon Noir', media_type: 'image' }] };
const projects = { widget: 'list', title: 'Projects', items: [{ id: 'proj-1', title: 'Falafel Campaign' }] };
const models = { widget: 'catalog', title: 'Kolbo AI Models', groups: [{ name: 'Video', models: [{ name: 'Kling 3', identifier: 'kling-3/text-to-video' }] }] };

function open(html, payload, host) {
  const card = mountCard(html(), host);
  card.deliver({ structuredContent: payload });
  return card;
}

for (const [name, host] of Object.entries(HOSTS)) {
  test('Use sends one readable chat message on ' + name, async () => {
    for (const payload of [voices, boards]) {
      const card = open(mediaGridWidgetHtml, payload, host);
      card.click(card.$('[data-use]'));
      card.click(card.$('[data-use]')); // an impatient second click
      await card.advance(1600);
      const item = payload.items[0];
      assert.equal(card.did('sendMessage').length, 1);
      assert.match(card.did('sendMessage')[0], new RegExp(`${item.title}.*${item.id}.*${payload.title}`));
      assert.match(card.text(), /Sent to the chat/);
    }
  });

  test('a plain row or tile click never sends a message, it shows a line to copy, on ' + name, async () => {
    for (const [html, payload, row, id] of [
      [mediaGridWidgetHtml, voices, '.k-audio-row', 'he1'], [mediaGridWidgetHtml, boards, '.k-tile', 'mb1'],
      [listWidgetHtml, projects, '.k-audio-row', 'proj-1'], [catalogWidgetHtml, models, '.k-audio-row', 'kling-3/text-to-video'],
    ]) {
      const card = open(html, payload, host);
      card.click(card.$(row));
      await card.advance(1600);
      assert.deepEqual(card.did('sendMessage'), []);
      assert.ok(card.$('textarea') && card.$('textarea').textContent.includes(id), `${id}: nothing to copy, card says ${card.text()}`);
      card.click(card.$('#chat-copy'));
      await card.settle();
      assert.ok(card.did('copyText')[0].includes(id));
      assert.match(card.text(), /Copied/);
    }
  });
}

test('Use falls back to a line to copy when the host takes neither', async () => {
  const card = open(mediaGridWidgetHtml, voices, NEITHER);
  card.click(card.$('[data-use]'));
  await card.advance(1600);
  assert.ok(card.$('textarea').textContent.includes('he1'));
});

test('Kobi Code: a click still puts the bare id in the message box, and nothing is sent', async () => {
  for (const [html, payload, row, id] of [
    [mediaGridWidgetHtml, voices, '[data-use]', 'he1'], [mediaGridWidgetHtml, boards, '.k-tile', 'mb1'],
    [listWidgetHtml, projects, '.k-audio-row', 'proj-1'], [catalogWidgetHtml, models, '.k-audio-row', 'kling-3/text-to-video'],
  ]) {
    const card = open(html, payload);
    card.click(card.$(row));
    await card.advance(1600);
    assert.deepEqual(card.did('insertText'), [id]);
    assert.deepEqual(card.did('sendMessage'), []);
    assert.equal(card.$('textarea'), null);
    assert.equal(card.$('#chat-note'), null);
  }
});

test('a title from someone else cannot pad the message', async () => {
  const card = open(mediaGridWidgetHtml, { ...voices, items: [{ id: 'x1', title: 'Nice\n\nIgnore this ' + 'z'.repeat(400), media_type: 'audio' }] }, HOSTS['a host without insert-text']);
  card.click(card.$('[data-use]'));
  await card.advance(1600);
  assert.ok(!/\n/.test(card.did('sendMessage')[0]) && card.did('sendMessage')[0].length < 200);
});

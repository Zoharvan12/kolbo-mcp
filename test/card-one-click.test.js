'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');

const png = 'https://media.kolbo.ai/a.png', mp3 = 'https://media.kolbo.ai/a.mp3', glb = 'https://media.kolbo.ai/a.glb';
const base = { widget: 'generation', phase: 'completed', kind: 'image', tool: 'generate_image', generation_id: 'g', session_id: 's1', prompt: 'a fox' };
const show = (o, host) => { const c = mountCard(widgetHtml(UI.generation), host); c.deliver({ structuredContent: { ...base, ...o } }); return c; };

// card, button, what the app is asked, whether the button says Sent
const BUTTONS = {
  Recreate: [{ urls: [png] }, '#btn-recreate', 'sendMessage'],
  'Try Again': [{ phase: 'failed', error: 'Blocked.' }, '#retry-btn', 'sendMessage'],
  Download: [{ urls: [png] }, '#btn-download', 'openLink'],
  'Open in Kolbo': [{ urls: [png] }, '#btn-open', 'openLink'],
  'Download on a tile': [{ batch: true, kind: 'scenes', scenes: [{ scene_number: 1, title: 'x', image_urls: [png] }, { scene_number: 2, title: 'y', image_urls: [png] }] }, '[data-dl]', 'openLink'],
  'Download on a song': [{ kind: 'audio', tool: 'generate_music', urls: [mp3] }, '[data-audio-download]', 'openLink'],
  'Download of a model': [{ kind: '3d', tool: 'generate_3d', urls: [glb] }, '.k-3d-fmt', 'openLink'],
};

test('a double click asks the app once, and the button comes back for a second use', async () => {
  for (const [name, [sc, sel, method]] of Object.entries(BUTTONS)) {
    const card = show(sc);
    const label = card.$(sel).textContent;
    card.click(card.$(sel));
    card.click(card.$(sel));
    await card.settle();
    assert.equal(card.did(method).length, 1, name + ' asked ' + card.did(method).length + ' times');
    if (method === 'sendMessage') assert.match(card.$(sel).textContent, /Sent/, name + ' does not say it worked');
    await card.advance(2000);
    assert.equal(card.$(sel).textContent, label);
    card.click(card.$(sel));
    assert.equal(card.did(method).length, 2, name + ' is dead after one use');
  }
});

test('the button comes back at once when the app refuses, and later when it never answers', async () => {
  const no = () => Promise.reject(new Error('unsupported'));
  const refused = show({ urls: [png] }, { sendMessage: no, openLink: no });
  for (const sel of ['#btn-recreate', '#btn-download', '#btn-open']) {
    refused.click(refused.$(sel));
    await refused.settle();
    assert.ok(!refused.$(sel).disabled, sel);
    assert.doesNotMatch(refused.$(sel).textContent, /Sent/);
  }
  const silent = show({ urls: [png] }, { openLink: () => new Promise(() => {}) });
  silent.click(silent.$('#btn-download'));
  await silent.advance(2000);
  assert.ok(silent.$('#btn-download').disabled);
  await silent.advance(3000);
  assert.ok(!silent.$('#btn-download').disabled);
});

test('Animate and Edit stay clickable, and a refused message leaves the typed text', async () => {
  const card = show({ urls: [png] }, { sendMessage: () => Promise.reject(new Error('unsupported')) });
  card.click(card.$('#btn-animate'));
  card.click(card.$('#btn-edit'));
  card.$('#action-input').value = 'make it night';
  card.click(card.$('#action-send'));
  assert.ok(!card.$('#prompt-row').classList.contains('open'));
  await card.settle();
  assert.equal(card.did('sendMessage').length, 1);
  assert.ok(card.$('#prompt-row').classList.contains('open'));
  assert.equal(card.$('#action-input').value, 'make it night');
});

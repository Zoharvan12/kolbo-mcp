'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');

const lost = (id) => ({ id, state: 'unknown', error: 'Please sign in again', http_status: 401 });
const pass = async (card, seconds) => { for (let i = 0; i < seconds; i++) await card.advance(1000); };

test('after Check status one answer brings the running card back', async () => {
  let answer = lost('v1');
  const card = mountCard(widgetHtml(UI.generation), { callTool: async () => ({ structuredContent: answer }) });
  card.deliver({ structuredContent: { widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video', generation_id: 'v1', prompt: 'a lake' } });
  await pass(card, 60);
  assert.match(card.text('#phase-chip'), /Tracking paused/);
  answer = { state: 'processing' };
  card.click(card.$('#status-btn'));
  await pass(card, 40);
  assert.match(card.text('#phase-chip'), /Generating/);
  assert.doesNotMatch(card.text('#stage'), /sign in/);
  assert.ok(card.$('#stop-btn') && !card.$('#status-btn'), card.text('#actions'));
});

test('a set comes back whole, with the clips that finished meanwhile', async () => {
  let answer = { all_done: false, items: [lost('v1'), lost('v2')] };
  const card = mountCard(widgetHtml(UI.generation), { callTool: async () => ({ structuredContent: answer }) });
  card.deliver({ structuredContent: { widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video', generation_id: 'v1', generation_ids: ['v1', 'v2'], prompts: ['a lake', 'a hill'], count: 2 } });
  await pass(card, 60);
  assert.match(card.text('#phase-chip'), /Tracking paused/);
  answer = { all_done: false, items: [{ id: 'v1', state: 'completed', url: 'https://media.kolbo.ai/1.mp4', urls: ['https://media.kolbo.ai/1.mp4'] }, { id: 'v2', state: 'processing' }] };
  card.click(card.$('#status-btn'));
  await pass(card, 40);
  assert.equal(card.$$('.k-skel').length, 2, card.text('#stage'));
  assert.ok(card.$('[data-cell="0"]').querySelector('video'));
  assert.ok(card.$('#stop-btn'));
});

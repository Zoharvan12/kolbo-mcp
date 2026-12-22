'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');
const { mount, tools, fakeApi } = require('./_card');

const file = (name) => 'https://media.kolbo.ai/' + name;
// Each id answers with its files in turn; null = still running.
function check(ids) {
  const routes = {};
  for (const [id, answers] of Object.entries(ids)) {
    routes['GET /v1/generate/' + id + '/status'] = (p, b, nth) => {
      const url = answers[Math.min(nth, answers.length) - 1];
      return url ? { success: true, state: 'completed', credits_used: 5, result: { urls: [url] } } : { success: true, state: 'processing' };
    };
  }
  return tools(fakeApi(routes));
}

test('checking several videos while one still runs shows the finished ones as videos', async () => {
  const call = check({ v1: [file('1.mp4')], v2: [file('2.mp4')], v3: [null, null, file('3.mp4')] });
  const asked = await call('get_generation_status', { generation_ids: ['v1', 'v2', 'v3'] });
  const card = mount({ call });
  await card.deliver(asked);
  assert.match(card.text('chips'), /3 videos/);
  await card.pass(1000);
  assert.match(card.cells['[data-cell="0"]'].innerHTML, /<video[^>]+1\.mp4/);
  await card.pass(30000);
  assert.equal((card.html('stage').match(/<video[^>]+\.mp4/g) || []).length, 3);
  // Reopened, it paints from what the first card stored.
  const again = mount({ call, storage: card.storage });
  await again.deliver(asked);
  assert.equal((again.html('stage').match(/<video[^>]+\.mp4/g) || []).length, 3);
});

test('a song can be played and a 3D model downloaded, next to pictures and videos', () => {
  const urls = [file('p.png'), file('v.mp4'), file('song.mp3'), file('robot.glb')];
  const show = (sc) => {
    const card = mountCard(widgetHtml(UI.generation));
    card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', tool: 'get_generation_status', count: 4, ...sc } });
    return card;
  };
  const kinds = (card) => card.$$('.k-skel').map((c) => ['video', 'audio', 'img', '[data-dl]'].find((sel) => c.querySelector(sel)));
  const checked = show({ kind: 'status', items: urls.map((url, i) => ({ id: 'g' + i, state: 'completed', url })) });
  // The same four from a set that was followed until it finished.
  const followed = show({ kind: 'image', generation_ids: urls.map((u, i) => 'g' + i), generations: urls.map((u, i) => ({ generation_id: 'g' + i, state: 'completed', result: { urls: [u] } })) });
  for (const card of [checked, followed]) {
    assert.deepEqual(kinds(card), ['img', 'video', 'audio', '[data-dl]']);
    assert.match(card.text('#chips'), /4 items/);
    card.click(card.$$('[data-dl]')[3]);
    assert.ok(card.did('openLink')[0].endsWith(encodeURIComponent(urls[3])));
  }
});

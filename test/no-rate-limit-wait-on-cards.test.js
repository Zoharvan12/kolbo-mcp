'use strict';
// The local server sits out the per-minute limit once, up to a minute. A read that a live card
// repeats, or that only names something on a card, must answer at once instead.
const test = require('node:test');
const assert = require('node:assert/strict');
const KolboClient = require('../src/client');
const { realServer } = require('./support/real-server');

test('status checks and the names on a card never wait for the per-minute limit', async (t) => {
  const waits = [];
  const real = KolboClient.prototype.request;
  t.mock.method(KolboClient.prototype, 'request', function (method, path, body, options) {
    if (method === 'GET' && options?.retry429 !== false) waits.push(path);
    return real.call(this, method, path, body, options);
  });
  const { call, calls } = realServer(t, {
    'GET /v1/models': { models: [] },
    'GET /v1/visual-dna': { visual_dnas: [] },
    'GET /v1/visual-dna/d1': { visual_dna: { id: 'd1', name: 'Nora' } },
    'GET /v1/moodboards': { moodboards: [] },
    'GET /v1/moodboards/m1': { moodboard: { id: 'm1', name: 'Noir' } },
    'GET /v1/presets': { presets: [] },
    'POST /v1/generate/image': { success: true, generation_id: 'g1' },
    'GET /v1/generate/g1/status': { state: 'completed', result: { urls: ['https://cdn.kolbo.ai/a.png'] } },
  }, { apps: true });
  await call('generate_image', { prompt: 'x', model: 'm', visual_dna_ids: ['d1'], moodboard_id: 'm1', preset_id: 'p1' });
  for (const wait of [false, true]) await call('get_generation_status', { generation_id: 'g1', wait });
  for (const path of ['/v1/visual-dna', '/v1/visual-dna/d1', '/v1/moodboards/m1', '/v1/presets', '/v1/generate/g1/status']) {
    assert.ok(calls.some((c) => c.path === path), `${path} was read`);
  }
  // Finding the model comes before the submit and decides what is billed, so it may wait.
  assert.deepEqual(waits.filter((path) => !/^\/v1\/models\?type=/.test(path)), []);
});

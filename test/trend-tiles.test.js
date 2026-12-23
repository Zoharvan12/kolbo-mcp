'use strict';
// What the trends cards offer: only real results can be played or downloaded.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const cover = 'https://x.test/cover.jpg';
const run = (status, extra) => ({ run_id: `r_${status}`, trend: 'vanish', trend_name: 'Vanish', trend_cover: cover, output_type: 'video', status, progress: 45, output: null, ...extra });

test('a run without a result shows its cover and state, with nothing to play or download', async (t) => {
  const states = { queued: 'Queued', running: 'Running', failed: 'Failed', cancel_requested: 'Cancelling', cancelled: 'Cancelled', needs_attention: 'Needs attention' };
  const { call } = realServer(t, { 'GET /v1/trends/runs': { status: true, data: { runs: Object.keys(states).map((s) => run(s)) } } });
  const result = await call('list_trend_runs', {});
  for (const tile of result.structuredContent.items) {
    const status = tile.id.slice(2);
    assert.equal(tile.subtitle, states[status]);
    assert.equal(tile.url, undefined, status);
    assert.equal(tile.thumbnail, cover);
    assert.equal(tile.media_type, 'image', 'the cover opens as the picture it is');
  }
  assert.equal(json(result).runs[1].progress, 45, 'the text keeps the progress');
});

test('a finished run keeps its video or image', async (t) => {
  const video = run('completed', { output: { type: 'video', url: 'https://x.test/o.mp4' } });
  const image = run('completed', { output_type: 'image', output: { type: 'image', url: 'https://x.test/o.png' } });
  const { call } = realServer(t, { 'GET /v1/trends/runs': { status: true, data: { runs: [video, image] } } });
  const [v, i] = (await call('list_trend_runs', {})).structuredContent.items;
  assert.deepEqual([v.url, v.media_type, v.thumbnail, v.subtitle], ['https://x.test/o.mp4', 'video', cover, 'Done']);
  assert.deepEqual([i.url, i.media_type, i.thumbnail], ['https://x.test/o.png', 'image', 'https://x.test/o.png']);
});

test('workflow trends can be filtered, and the Morphious styles are pointed to', async (t) => {
  const { call, calls, tool } = realServer(t, { 'GET /v1/trends': { status: true, data: { trends: [{ slug: 'w', name: 'W', family: 'workflow', output_type: 'video' }] } } });
  assert.equal(tool('list_trends').inputSchema.safeParse({ family: 'workflow' }).success, true);
  assert.match(tool('list_trends').description, /list_morphious_styles/);
  assert.equal(json(await call('list_trends', { family: 'workflow' })).count, 1);
  assert.deepEqual(calls.map((c) => [c.path, c.query]), [['/v1/trends', { family: 'workflow' }]]);
});

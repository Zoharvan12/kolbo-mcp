'use strict';
// needs_attention is an end state: the run stopped because a step could not be confirmed, and it never moves again.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, onFakeClock, json } = require('./support/real-server');

const stopped = { status: true, data: { run_id: 'run_abc', trend: 'vanish', status: 'needs_attention', progress: 60, output: null, error: null, finished_at: '2026-12-01T10:00:00Z' } };
const routes = { 'POST /v1/trends/vanish/runs': stopped, 'GET /v1/trends/runs/run_abc': stopped };
const start = { slug: 'vanish', inputs: { photo: 'https://x.test/a.jpg' } };

test('a run that stopped for attention is reported at once as ended, not as still running', async (t) => {
  for (const [name, args] of [['get_trend_run', { run_id: 'run_abc', wait: true }], ['get_trend_run', { run_id: 'run_abc' }], ['run_trend', start]]) {
    const { seconds, result } = await onFakeClock(t, () => realServer(t, routes, { apps: true }).call(name, args));
    const run = json(result);
    assert.ok(seconds <= 2, `${name} blocked for ${seconds} s`);
    assert.equal(run.status, 'needs_attention');
    assert.doesNotMatch(run._hint, /Still running|wait=true/);
    assert.match(run._hint, /could not confirm/);
    assert.match(run._hint, /do not start it again/);
  }
});

test('the description names the state among the final ones', (t) => {
  assert.match(realServer(t, {}).tool('get_trend_run').description, /needs_attention/);
});

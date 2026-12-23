'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, onFakeClock, json } = require('./support/real-server');

const cut = { video_url: 'https://media.kolbo.ai/a.mp4', start_time: 1, end_time: 4 };
const start = (t, answer, opts) => realServer(t, { 'POST /v1/video/trim': { success: true, jobId: 't1', status: 'processing' }, 'GET /v1/video/trim/t1': answer }, opts);

test('a failed trim says why, and is an error', async (t) => {
  const { call } = start(t, { success: true, jobId: 't1', status: 'failed', error: 'Source video is longer than the 60 minute limit.' });
  const { result } = await onFakeClock(t, () => call('trim_video', cut));
  assert.equal(result.isError, true);
  const out = json(result);
  assert.deepEqual([out.job_id, out.status, out.video_url], ['t1', 'failed', null]);
  assert.equal(out.error, 'Source video is longer than the 60 minute limit.');
});

test('a finished trim keeps its answer', async (t) => {
  const { call } = start(t, { success: true, jobId: 't1', status: 'completed', url: 'https://media.kolbo.ai/cut.mp4' });
  const { result } = await onFakeClock(t, () => call('trim_video', cut));
  assert.deepEqual(json(result), { job_id: 't1', status: 'completed', video_url: 'https://media.kolbo.ai/cut.mp4' });
  assert.equal(result.isError, undefined);
});

for (const [host, opts, limit] of [['the hosted connector', { apps: true, remote: true }, 50], ['a text host', {}, 155]]) {
  test(`a slow trim answers ${host} in time, and the same call with job_id only checks it`, async (t) => {
    let answer = { success: true, jobId: 't1', status: 'processing' };
    const { call, calls } = start(t, () => answer, opts);
    const { seconds, result } = await onFakeClock(t, () => call('trim_video', cut));
    assert.ok(result && seconds <= limit, `it held the call for ${seconds} seconds`);
    const out = json(result);
    assert.equal(out.status, 'processing');
    assert.match(out._hint, /job_id="t1"/);

    answer = { success: true, jobId: 't1', status: 'completed', url: 'https://media.kolbo.ai/cut.mp4' };
    const again = await onFakeClock(t, () => call('trim_video', { ...cut, job_id: 't1' }));
    assert.equal(json(again.result).video_url, 'https://media.kolbo.ai/cut.mp4');
    assert.equal(calls.filter((c) => c.method === 'POST').length, 1, 'the clip is not cut a second time');
  });
}

test('one failed status read does not lose the job', async (t) => {
  const { call } = start(t, (_body, n) => (n === 1 ? { status: 503, body: { success: false, error: 'restarting' } } : { success: true, jobId: 't1', status: 'completed', url: 'https://media.kolbo.ai/cut.mp4' }));
  const { result } = await onFakeClock(t, () => call('trim_video', cut));
  assert.equal(json(result).video_url, 'https://media.kolbo.ai/cut.mp4');
});

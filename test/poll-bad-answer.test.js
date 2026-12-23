'use strict';
// The job is submitted and paid. A bad answer to a status check must be waited out, or name the job.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const done = { state: 'completed', result: { urls: ['https://media.kolbo.ai/a.mp4'], content: 'hello' } };
const JOBS = [
  ['generate_video', '/v1/generate/video', { prompt: 'a red boat', model: 'vid' }, { generation_id: 'job1' }],
  ['chat_send_message', '/v1/chat', { message: 'hi', model: 'vid' }, { message_id: 'job1', session_id: 's1' }],
];
const serve = (t, path, started, status) => realServer(t, {
  'GET /v1/models': { models: [{ identifier: 'vid', name: 'vid', type: ['text_to_video', 'text'] }] },
  [`POST ${path}`]: { success: true, poll_interval_hint: 0.001, ...started },
  'GET /v1/generate/job1/status': status,
});

for (const [name, path, args, started] of JOBS) {
  test(`${name}: one gateway page or cut-off answer is waited out`, async (t) => {
    const bad = [502, 520, 521, 522, 523, 524, 530].map((status) => ({ status, raw: '<html>error</html>' }));
    for (const first of [...bad, { status: 200, raw: '{"state":"comp' }]) {
      const { call } = serve(t, path, started, (_body, nth) => (nth === 1 ? first : done));
      const result = await call(name, args);
      assert.ok(!result.isError && /a\.mp4|hello/.test(result.content[0].text), `${first.status} ${first.raw}`);
    }
  });

  test(`${name}: an error that ends the wait names the job and says not to run it again`, async (t) => {
    const { call } = serve(t, path, started, { status: 401, body: { message: 'Sign in again.', tokenExpired: true } });
    await assert.rejects(call(name, args), (err) => {
      assert.match(err.message, /^Job job1 was submitted and may still be running: call get_generation_status/);
      assert.match(err.message, /do not run this tool again/);
      assert.match(err.message, /Sign in again\. \[KOLBO_AUTH_EXPIRED\]$/, 'the reason and its tag stay');
      assert.equal(err.status, 401);
      return true;
    });
  });

  test(`${name}: a real failure is reported as it is`, async (t) => {
    const failed = serve(t, path, started, { state: 'failed', result: null, error: 'Blocked by the content filter' });
    await assert.rejects(failed.call(name, args), (err) => /^Generation failed/.test(err.message) && !/may still be running/.test(err.message));
  });
}

test('an API refusal sent with status 200 is not mistaken for a cut-off answer', async (t) => {
  const { call, calls } = serve(t, JOBS[0][1], JOBS[0][3], { status: 200, body: { success: false, error: 'Generation not found' } });
  await assert.rejects(call(...['generate_video', JOBS[0][2]]), /Generation not found/);
  assert.equal(calls.filter((c) => /status$/.test(c.path)).length, 1);
});

test('generate_creative_director: an error that ends the wait names the set and the tool that reads it', async (t) => {
  const { call } = realServer(t, {
    'GET /v1/models': { models: [] },
    'POST /v1/generate/creative-director': { success: true, generation_id: 'set1', poll_interval_hint: 0.001 },
    'GET /v1/generate/creative-director/set1/status': { status: 401, body: { message: 'Sign in again.', tokenExpired: true } },
  });
  await assert.rejects(call('generate_creative_director', { prompt: 'a red boat', scene_count: 2 }), (err) => {
    assert.match(err.message, /^Set set1 was submitted and may still be running: call get_creative_director_status/);
    assert.match(err.message, /do not run this tool again/);
    assert.match(err.message, /\[KOLBO_AUTH_EXPIRED\]$/);
    return true;
  });
});

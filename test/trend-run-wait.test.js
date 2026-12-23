'use strict';
// A trend run is paid for the moment it starts: the agent must always get its id and retry key back.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, onFakeClock, json } = require('./support/real-server');

const RUNS = '/v1/trends/vanish/runs';
const running = { status: true, data: { run_id: 'run_abc', trend: 'vanish', status: 'running', progress: 10, output: null } };
const args = { slug: 'vanish', inputs: { photo: 'https://x.test/a.jpg' } };

test('run_trend on the connector answers inside the 60 s host limit with the run id and key', async (t) => {
  const { call, calls } = realServer(t, { [`POST ${RUNS}`]: running, 'GET /v1/trends/runs/run_abc': running }, { apps: true });
  const { seconds, result } = await onFakeClock(t, () => call('run_trend', args));
  assert.ok(seconds <= 50, `answered after ${seconds} s`);
  const run = json(result);
  assert.equal(run.run_id, 'run_abc');
  assert.equal(run.idempotency_key, calls[0].body.idempotency_key);
  assert.match(run._hint, /get_trend_run/);
});

test('a slow start counts against the same window', async (t) => {
  const slow = () => new Promise((resolve) => setTimeout(() => resolve(running), 20000));
  const { call } = realServer(t, { [`POST ${RUNS}`]: slow, 'GET /v1/trends/runs/run_abc': running }, { apps: true });
  const { seconds } = await onFakeClock(t, () => call('run_trend', args));
  assert.ok(seconds <= 50, `answered after ${seconds} s`);
});

test('get_trend_run wait=true has the same limit on the connector and keeps 150 s on stdio', async (t) => {
  const routes = { 'GET /v1/trends/runs/run_abc': running };
  const hosted = await onFakeClock(t, () => realServer(t, routes, { apps: true }).call('get_trend_run', { run_id: 'run_abc', wait: true }));
  assert.ok(hosted.seconds <= 50, `answered after ${hosted.seconds} s`);
  const local = await onFakeClock(t, () => realServer(t, routes).call('get_trend_run', { run_id: 'run_abc', wait: true }));
  assert.ok(local.seconds >= 145 && local.seconds <= 155, `answered after ${local.seconds} s`);
});

test('the wait reports progress so the connection is not silent', async (t) => {
  const { call } = realServer(t, { 'GET /v1/trends/runs/run_abc': running }, { apps: true });
  const sent = [];
  const extra = { _meta: { progressToken: 1 }, sendNotification: async (n) => { sent.push(n.method); } };
  await onFakeClock(t, () => call('get_trend_run', { run_id: 'run_abc', wait: true }, extra));
  assert.ok(sent.length > 3 && sent.every((m) => m === 'notifications/progress'));
});

test('a hiccup while checking a started run is retried, not turned into an error', async (t) => {
  const done = { status: true, data: { ...running.data, status: 'completed', output: { type: 'video', url: 'https://x.test/o.mp4' } } };
  const { call, calls } = realServer(t, {
    [`POST ${RUNS}`]: running,
    'GET /v1/trends/runs/run_abc': (_b, n) => (n === 1 ? { status: 502, body: { error: 'Bad gateway' } } : done),
  });
  const { result } = await onFakeClock(t, () => call('run_trend', args));
  assert.equal(json(result).status, 'completed');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
});

test('a started run is handed back even when it cannot be read at all', async (t) => {
  const { call, calls } = realServer(t, { [`POST ${RUNS}`]: running, 'GET /v1/trends/runs/run_abc': { status: 403, body: { error: 'No access' } } });
  const { result } = await onFakeClock(t, () => call('run_trend', args));
  const run = json(result);
  assert.equal(run.run_id, 'run_abc');
  assert.equal(run.idempotency_key, calls[0].body.idempotency_key);
});

test('an uncertain start names the key to retry with; a clear refusal does not', async (t) => {
  const uncertain = realServer(t, { [`POST ${RUNS}`]: { status: 502, body: { error: 'Bad gateway' } } });
  await assert.rejects(uncertain.call('run_trend', args), (err) => {
    assert.match(err.message, /Bad gateway/);
    assert.ok(err.message.includes(uncertain.calls[0].body.idempotency_key));
    return true;
  });
  const dropped = realServer(t, { [`POST ${RUNS}`]: () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(dropped.call('run_trend', args), (err) => err.message.includes(dropped.calls[0].body.idempotency_key));
  const refusals = [{ status: 400, body: { error: 'Photo is missing' } }, () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); }];
  for (const refusal of refusals) {
    const refused = realServer(t, { [`POST ${RUNS}`]: refusal });
    await assert.rejects(refused.call('run_trend', args), (err) => {
      assert.ok(!err.message.includes('idempotency_key'));
      return true;
    });
  }
});

test('a start that outlasts the connector window is given up in time, with the key', async (t) => {
  process.env.KOLBO_MCP_WAIT_MS = '200';
  t.after(() => { delete process.env.KOLBO_MCP_WAIT_MS; });
  const never = (_b, _n, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  const { call, calls } = realServer(t, { [`POST ${RUNS}`]: never }, { apps: true });
  const keepAlive = setTimeout(() => {}, 5000); // AbortSignal.timeout does not hold the process open
  t.after(() => clearTimeout(keepAlive));
  await assert.rejects(call('run_trend', args), (err) => err.message.includes(calls[0].body.idempotency_key));
});

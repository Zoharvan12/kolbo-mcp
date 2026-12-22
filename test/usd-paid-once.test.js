'use strict';
// A dollar-billed job is paid when it is confirmed. Whatever happens to the answer after that, the user must
// be able to reach the job, and asking again must never buy it a second time without a new price.
const test = require('node:test');
const assert = require('node:assert/strict');
const usd = require('../src/usd');
const progress = require('../src/progress');
const { onFakeClock, json } = require('./support/real-server');

const client = { apiKey: 'test-key', baseUrl: 'https://example.test/api' };
const ID = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const video = { id: 'vid', name: 'Video model', quoteSupported: true, types: ['text_to_video'],
  quoteCapabilities: { durations: [5], resolutions: ['720p'], aspectRatios: ['16:9'] } };
const args = { prompt: 'a red boat', model: 'vid' };
const make = () => usd.call('generate_video', args, client);

/** Like the API: one idempotency key is one paid job, and a used quote stays valid for its own key. */
function api(t, { state = () => 'running', submit = () => {}, read = () => {} } = {}) {
  usd._reset();
  const paid = {}; // idempotency key -> job id
  const seen = { quotes: 0, submits: 0, reads: 0, get jobs() { return Object.keys(paid).length; } };
  const answer = (status, body) => ({ ok: status < 400, status, statusText: '', json: async () => (typeof body === 'string' ? JSON.parse(body) : body) });
  t.mock.method(global, 'fetch', async (url, init = {}) => {
    if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    const path = new URL(url).pathname.replace('/api/developer-console', '');
    if (path === '/catalog') return answer(200, { models: [video], nextPage: null });
    if (path === '/quotes') return answer(200, { id: `q${++seen.quotes}`, account: 'a', request: JSON.parse(init.body), amountMicroUsd: 900000, expiresAt: new Date(Date.now() + 600000).toISOString() });
    if (path === '/jobs') {
      const { idempotencyKey } = JSON.parse(init.body);
      paid[idempotencyKey] ||= ID(seen.jobs + 1);
      return submit(++seen.submits, answer) || answer(202, { id: paid[idempotencyKey], status: 'queued', model: 'vid', amountMicroUsd: 900000 });
    }
    const id = path.split('/').pop();
    const bad = read(++seen.reads, answer);
    if (bad) return bad;
    if (!Object.values(paid).includes(id)) return answer(404, { error: { code: 'JOB_NOT_FOUND' } });
    const status = state(id);
    return answer(200, { id, status, model: 'vid', amountMicroUsd: 900000, chargedMicroUsd: status === 'completed' ? 900000 : 0,
      ...(status === 'completed' && { result: { url: 'https://media.kolbo.ai/a.mp4', expiresAt: '2027-01-01T00:00:00.000Z' } }) });
  });
  return seen;
}

test('every dollar tool answers before a host with a 60 second limit gives up, with the job id', async (t) => {
  const seen = api(t);
  assert.equal(json(await make()).state, 'quoted');
  const run = await onFakeClock(t, make);
  assert.ok(run.seconds < 55, `the confirming call took ${run.seconds} s`);
  assert.equal(json(run.result).generation_id, ID(1));
  assert.equal(json(run.result).state, 'running');
  for (const wait of [{ wait: true }, { wait: true, wait_seconds: 180 }]) {
    const check = await onFakeClock(t, () => usd.call('get_generation_status', { generation_id: ID(1), ...wait }, client));
    assert.ok(check.seconds < 55, `the status call took ${check.seconds} s`);
    assert.equal(json(check.result).generation_id, ID(1));
  }
  assert.equal(seen.jobs, 1);
});

test('a host that gave up gets the same paid job back, and only then a new price', async (t) => {
  let state = 'running';
  const seen = api(t, { state: () => state });
  await make();
  const host = new AbortController();
  const lost = progress.run({ signal: host.signal }, make);
  setTimeout(() => host.abort(new Error('Request timed out')), 50);
  await assert.rejects(lost, { name: 'AbortError' });
  assert.equal(seen.jobs, 1);

  state = 'completed';
  const again = json(await make());
  assert.equal(again.generation_id, ID(1));
  assert.equal(again.state, 'completed');
  assert.match(again._same_job, /already/);
  assert.match(again._same_job, /new price/, 'says how to buy another one');
  assert.equal(seen.jobs, 1);

  assert.equal(json(await make()).state, 'quoted', 'a second one can still be bought');
  const second = json(await make());
  assert.equal(second.generation_id, ID(2));
  assert.equal(second._same_job, undefined, 'a new job is not called an old one');
});

test('repeating a call while its job is running returns that job', async (t) => {
  let state = 'running';
  const seen = api(t, { state: () => state });
  await make();
  assert.equal(json((await onFakeClock(t, make)).result)._same_job, undefined);
  const repeat = json((await onFakeClock(t, make)).result);
  assert.equal(repeat.generation_id, ID(1));
  assert.match(repeat._same_job, /finished/);
  assert.equal(seen.jobs, 1);
  // Seen as finished by the status tool: the same call is a new purchase again.
  state = 'completed';
  await usd.call('get_generation_status', { generation_id: ID(1) }, client);
  assert.equal(json(await make()).state, 'quoted');
});

test('a job handed over while running is remembered for minutes, not for the whole day', async (t) => {
  for (const [minutes, expected] of [[4, 'completed'], [6, 'quoted']]) {
    let state = 'running';
    api(t, { state: () => state });
    await make();
    const { seconds } = await onFakeClock(t, make); // this clock starts at 0
    state = 'completed';
    t.mock.timers.enable({ apis: ['Date'], now: seconds * 1000 + minutes * 60000 });
    assert.equal(json(await make()).state, expected, `after ${minutes} minutes`);
    t.mock.timers.reset();
  }
});

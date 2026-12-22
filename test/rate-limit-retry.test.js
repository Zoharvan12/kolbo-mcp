const test = require('node:test');
const assert = require('node:assert/strict');

const KolboClient = require('../src/client');
const progress = require('../src/progress');
const { pollUntilDone } = require('../src/polling');

const reply = (data, status = 200, retryAfter = null) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: status === 200 ? 'OK' : 'Error',
  headers: { get: (name) => (name.toLowerCase() === 'retry-after' ? retryAfter : null) },
  json: async () => data,
});
const refused = (retryAfter) => reply({ status: false, error: 'Too many requests to sdk' }, 429, retryAfter);

// Answers in order; the last one repeats.
function serve(t, ...answers) {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    if (options.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    calls.push(`${options.method} ${new URL(url).pathname}`);
    return answers[Math.min(calls.length, answers.length) - 1];
  });
  return calls;
}
const newClient = (opts) => new KolboClient({ apiKey: 'test-key', apiBase: 'https://example.test/api', ...opts });

test('a generation refused by the per-minute limit waits and is sent once more', async (t) => {
  const calls = serve(t, refused('0'), reply({ success: true, generation_id: 'g1' }));
  const result = await newClient().post('/v1/generate/elements', { prompt: 'x' });
  assert.equal(result.generation_id, 'g1');
  assert.deepEqual(calls, ['POST /api/v1/generate/elements', 'POST /api/v1/generate/elements']);
});

test('a read refused by the per-minute limit waits and is sent once more', async (t) => {
  const calls = serve(t, refused('0'), reply({ models: [] }));
  assert.deepEqual(await newClient().get('/v1/models'), { models: [] });
  assert.equal(calls.length, 2);
});

test('a second refusal comes back as the error', async (t) => {
  const calls = serve(t, refused('0'));
  await assert.rejects(newClient().post('/v1/generate/image', {}), { status: 429, message: /Too many requests to sdk/ });
  assert.equal(calls.length, 2);
});

test('no wait without Retry-After, for a long wait, for another status or for a change', async (t) => {
  const cases = [
    ['post', refused(null)],
    ['post', refused('66')],
    ['post', reply({ error: 'busy' }, 503, '0')],
    ['put', refused('0')],
    ['delete', refused('0')],
  ];
  for (const [method, answer] of cases) {
    const calls = serve(t, answer);
    await assert.rejects(newClient()[method]('/v1/generate/image', {}), { name: 'KolboApiError' });
    assert.equal(calls.length, 1, method);
    t.mock.restoreAll();
  }
});

test('the hosted connector never waits past the moment its host gives up on the call', async (t) => {
  // Submitting after that starts a paid generation nobody is waiting for.
  const calls = serve(t, refused('50'));
  await assert.rejects(newClient({ apps: true }).post('/v1/generate/image', {}), { status: 429 });
  assert.equal(calls.length, 1);
});

test('stopping the call during the wait sends nothing more', async (t) => {
  const calls = serve(t, refused('30'), reply({ success: true, generation_id: 'g1' }));
  const controller = new AbortController();
  const started = Date.now();
  await assert.rejects(progress.run({ signal: controller.signal }, async () => {
    setTimeout(() => controller.abort(), 50);
    await newClient().post('/v1/generate/image', {});
  }), { name: 'AbortError' });
  assert.equal(calls.length, 1);
  assert.ok(Date.now() - started < 2000, 'a stop must not sit out the wait');
});

test('a refused status check never holds the poll loop past its own window', async (t) => {
  const calls = serve(t, refused('30'));
  const started = Date.now();
  await assert.rejects(pollUntilDone(newClient(), 'g1', { interval: 100, timeout: 300 }), { timedOut: true });
  assert.ok(Date.now() - started < 2000, 'the poll loop has its own backoff');
  assert.ok(calls.length > 1);
});

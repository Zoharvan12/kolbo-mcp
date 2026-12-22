const test = require('node:test');
const assert = require('node:assert/strict');

const http = require('node:http');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const KolboClient = require('../src/client');
const { createServer } = require('../src/index');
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
const newClient = (opts) => new KolboClient({ apiKey: 'test-key', apiBase: 'https://example.test/api', waitOnRateLimit: true, ...opts });

/** One tool call through the whole server, built the way a host builds it. */
async function callTool(t, opts, name, args) {
  const server = createServer({ apiKey: 'test-key', apiBase: 'https://example.test/api', ...opts });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await server.connect(a);
  await client.connect(b);
  t.after(() => client.close());
  return client.callTool({ name, arguments: args });
}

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

// The hosted connector's host drops a call at 60s, after a wait for the picture itself; Kobi web
// embeds the tools and its Stop does not reach a waiting call. Either way a paid job would start
// that nobody sees, so both get the refusal at once.
for (const [host, opts] of [['the hosted connector', { apps: true, remote: true }], ['a host that embeds the tools', { apps: false }]]) {
  test(`${host} gets the refusal at once, and no paid job starts later`, async (t) => {
    const calls = serve(t, refused('0'), reply({ success: true, generation_id: 'g1' }));
    const result = await callTool(t, opts, 'generate_image', { prompt: 'x' });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Too many requests to sdk/);
    assert.deepEqual(calls.filter((c) => c.startsWith('POST')), ['POST /api/v1/generate/image']);
  });
}

test('an upload still waits once on every host, but not past the 60s of the hosted connector', async (t) => {
  const form = () => { const FormData = require('form-data'); const f = new FormData(); f.append('file', Buffer.from('x'), { filename: 'a.png' }); return f; };
  const calls = serve(t, refused('0'), reply({ media: { url: 'https://media.kolbo.ai/a.png' } }));
  await newClient({ waitOnRateLimit: undefined, apps: true }).postMultipart('/v1/media/upload', form());
  assert.equal(calls.length, 2);
  t.mock.restoreAll();
  const late = serve(t, refused('50'));
  await assert.rejects(newClient({ apps: true }).postMultipart('/v1/media/upload', form()), { status: 429 });
  assert.equal(late.length, 1);
});

test('the local program is the one that waits', async (t) => {
  let hits = 0;
  const api = http.createServer((req, res) => {
    const refuse = req.url.includes('/moodboards') && ++hits === 1;
    res.writeHead(refuse ? 429 : 200, { 'content-type': 'application/json', ...(refuse ? { 'retry-after': '0' } : {}) });
    res.end(JSON.stringify(refuse ? { success: false, error: 'Too many requests' } : { success: true, moodboards: [] }));
  });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  t.after(() => api.close());
  const client = new Client({ name: 'opencode', version: '1' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(__dirname, '..', 'bin', 'kolbo-mcp.js')],
    env: { ...process.env, KOLBO_API_KEY: 'test-key', KOLBO_API_URL: `http://127.0.0.1:${api.address().port}/api` },
  }), { timeout: 180_000 });
  const result = await client.callTool({ name: 'list_moodboards', arguments: {} });
  assert.ok(!result.isError, JSON.stringify(result));
  assert.equal(hits, 2);
});

// Cards say "No updates here" when a status read takes 30s, and read again by themselves.
test('a status read is never held back, nor is a lookup that only decorates the card', async (t) => {
  const calls = serve(t, refused('30'));
  const started = Date.now();
  await callTool(t, { waitOnRateLimit: true }, 'get_generation_status', { generation_id: 'g1' });
  await callTool(t, { waitOnRateLimit: true }, 'get_creative_director_status', { generation_id: 'g1' });
  assert.ok(Date.now() - started < 5000);
  assert.equal(calls.filter((c) => c.endsWith('/status')).length, 2, calls.join(', '));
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

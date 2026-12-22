const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');
const { pollOrTimedOut } = require('../src/tools/_shared');

const ID = 'a'.repeat(24);

function reply(data) {
  return { ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => data };
}

/** Run one real generate_sound call and return the progress notifications the host got. */
async function notices(t, { env = {}, name = 'opencode', progressToken = true } = {}) {
  const keys = ['KOLBO_GENERATION_NOTICE', 'KOLBO_CALLER_SESSION_ID'];
  const before = keys.map((k) => process.env[k]);
  keys.forEach((k) => { delete process.env[k]; });
  Object.assign(process.env, env);
  t.mock.method(global, 'fetch', async (url, options) => reply(
    options.method === 'POST'
      ? { success: true, generation_id: ID, poll_interval_hint: 0.01 }
      : { success: true, state: 'completed', result: { urls: ['https://media.kolbo.ai/a.mp3'] } }
  ));
  const server = createServer({ apiKey: 'kolbo_live_test', apiBase: 'https://example.test/api' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name, version: '1.0.0' });
  const got = [];
  try {
    await server.connect(a);
    await client.connect(b);
    const result = await client.callTool(
      { name: 'generate_sound', arguments: { prompt: 'rain' } }, undefined,
      progressToken ? { onprogress: (p) => got.push(p) } : {}
    );
    assert.ok(!result.isError, JSON.stringify(result));
  } finally {
    await client.close();
    t.mock.restoreAll();
    keys.forEach((k, i) => { if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]; });
  }
  return got.filter((p) => p.message !== undefined).map((p) => p.message);
}

test('KOLBO_GENERATION_NOTICE=1 announces the generation id to any host that asked for progress', async (t) => {
  const messages = await notices(t, { env: { KOLBO_GENERATION_NOTICE: '1' } });
  assert.deepEqual(messages.map((m) => JSON.parse(m)), [{ generation_id: ID }]);
});

test('without the flag only the old Kolbo Code client is told', async (t) => {
  assert.deepEqual(await notices(t), []);
  // The old app sets this one too, so it must not switch the notice on.
  assert.deepEqual(await notices(t, { env: { KOLBO_CALLER_SESSION_ID: 'kolbo-code:x' }, name: 'claude-code' }), []);
  assert.deepEqual(await notices(t, { env: { KOLBO_GENERATION_NOTICE: '0' } }), []);
  assert.equal((await notices(t, { name: 'kolbo' })).length, 1);
});

test('no progress token, no notice', async (t) => {
  assert.deepEqual(await notices(t, { env: { KOLBO_GENERATION_NOTICE: '1' }, progressToken: false }), []);
});

test('a timed-out result starts with the generation id', async () => {
  const poll = await pollOrTimedOut({ get: async () => ({ state: 'processing' }) }, ID, { interval: 1, timeout: 20 });
  const body = JSON.parse(poll.timedOut.content[0].text);
  assert.equal(Object.keys(body)[0], 'generation_id');
  assert.equal(body.generation_id, ID);
  assert.equal(body._timed_out, true);
});

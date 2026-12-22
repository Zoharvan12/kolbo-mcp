'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

// Throwaway home: never the real key store.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-net-'));
for (const k of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME']) process.env[k] = home;
for (const k of ['KOLBO_API_KEY', 'KOLBO_API_URL', 'KOLBO_API_BASE', 'KOLBO_PARTNER_PROFILE', 'KOLBO_CALLER_SESSION_ID']) delete process.env[k];
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const KolboClient = require('../src/client');
const { browserLogin } = require('../src/auth');
const { pollUntilDone } = require('../src/polling');
const usd = require('../src/usd');

/** An address nothing listens on. */
const closedPort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const plain = /Could not reach Kolbo at 127\.0\.0\.1:\d+\. Check the internet connection, VPN or firewall\./;
const form = { getHeaders: () => ({ 'content-type': 'multipart/form-data; boundary=x' }), getBuffer: () => Buffer.from('x') };

test('an unreachable Kolbo is said in plain words, whatever the call', async () => {
  const apiBase = `http://127.0.0.1:${await closedPort()}/api`;
  const client = new KolboClient({ apiKey: 'k', apiBase });
  for (const attempt of [() => client.get('/v1/models'), () => client.post('/v1/generate/image', {}), () => client.postMultipart('/v1/media/upload', form),
    () => browserLogin({ apiBase }), () => usd.call('check_credits', {}, client).then((r) => { throw new Error(r.content[0].text); })]) {
    await assert.rejects(attempt(), (error) => { assert.match(error.message, plain); assert.doesNotMatch(error.message, /fetch failed/); return true; });
  }
  const error = await client.get('/v1/models').catch((e) => e);
  assert.equal(error.code, 'NETWORK_ERROR');
  const badKey = await new KolboClient({ apiKey: 'k\nx', apiBase }).get('/v1/models').catch((e) => e);
  assert.doesNotMatch(badKey.message, plain, 'a broken key is not a network problem');
  assert.equal(error.cause?.cause?.code, 'ECONNREFUSED', 'the original error is kept for logs');
});

test('a key with a stray character is explained in plain words and never shown', async (t) => {
  let sent = 0;
  t.mock.method(global, 'fetch', async (_url, init) => { new Headers(init.headers); sent++; return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) }; });
  for (const key of ['kolbo_SECRET1\nSECRET2', '\u201ckolbo_SECRET\u201d', 'kolbo SECRET', 'kolbo_SECRET\u200b', 'kolbo_SECRET\u00a0']) {
    const client = new KolboClient({ apiKey: key, apiBase: 'https://example.test/api' });
    for (const attempt of [() => client.get('/v1/models'), () => client.post('/v1/generate/video', {}), () => client.postMultipart('/v1/media/upload', form),
      () => usd.call('check_credits', {}, client).then((r) => { throw new Error(r.content[0].text); })]) {
      await assert.rejects(attempt(), (error) => {
        assert.match(error.message, /^The Kolbo API key contains a character that does not belong in it .*app\.kolbo\.ai\/developer/);
        assert.doesNotMatch(`${error.message} ${error.stack} ${error.cause || ''}`, /SECRET/);
        return true;
      });
    }
  }
  assert.equal(sent, 0);
  // A line break at the end of the key works: fetch drops it.
  assert.equal((await new KolboClient({ apiKey: 'kolbo_ok\r\n', apiBase: 'https://example.test/api' }).get('/v1/models')).ok, true);
});

test('a submit whose connection drops warns that it may have started; one that never left does not', async (t) => {
  const client = new KolboClient({ apiKey: 'k', apiBase: 'https://example.test/api' });
  const drop = (code) => t.mock.method(global, 'fetch', async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code }) }); });
  const maybe = /check get_generation_status or list_media before trying again; it may have started/;
  drop('ECONNRESET');
  await assert.rejects(client.post('/v1/generate/video', {}), maybe);
  await assert.rejects(client.postMultipart('/v1/generate/elements', form), maybe);
  await assert.rejects(client.get('/v1/models'), (e) => !maybe.test(e.message));
  t.mock.restoreAll();
  drop('ENOTFOUND');
  await assert.rejects(client.post('/v1/generate/video', {}), (e) => !maybe.test(e.message));
});

test('under Bun, an unreachable Kolbo is told apart from a submit that may have started', async (t) => {
  const client = new KolboClient({ apiKey: 'k', apiBase: 'https://example.test/api' });
  const maybe = /it may have started/;
  // Bun puts the code on the error itself: a plain Error up to 1.3, a TypeError from 1.4.
  for (const [Kind, code, warns] of [[Error, 'ConnectionRefused', false], [Error, 'FailedToOpenSocket', false], [Error, 'ECONNRESET', true], [Error, 'ConnectionClosed', true],
    [TypeError, 'ECONNREFUSED', false], [TypeError, 'ENOTFOUND', false], [TypeError, 'ECONNRESET', true]]) {
    t.mock.method(global, 'fetch', async () => { throw Object.assign(new Kind('Unable to connect. Is the computer able to access the url?'), { code }); });
    await assert.rejects(client.post('/v1/generate/video', {}), (error) => {
      assert.match(error.message, /^Could not reach Kolbo at example\.test/, `${Kind.name} ${code}`);
      assert.equal(maybe.test(error.message), warns, `${Kind.name} ${code}`);
      assert.equal(error.status, 0);
      return true;
    });
    t.mock.restoreAll();
  }
  // A wrong address is still not called a network problem.
  await assert.rejects(new KolboClient({ apiKey: 'k', apiBase: 'not-a-url' }).get('/v1/models'), (error) => !/Could not reach/.test(error.message));
});

test('one dropped status check does not end the wait for a paid job', async (t) => {
  let reads = 0;
  t.mock.method(global, 'fetch', async () => {
    if (++reads === 1) throw new TypeError('fetch failed');
    return { ok: true, status: 200, json: async () => ({ state: 'completed', result: { urls: ['https://media.kolbo.ai/a.mp4'] } }) };
  });
  const client = new KolboClient({ apiKey: 'k', apiBase: 'https://example.test/api' });
  const result = await pollUntilDone(client, 'g1', { interval: 5, timeout: 5000 });
  assert.equal(result.state, 'completed');
  assert.equal(reads, 2);
});

test('a file that did not upload is not called a generation that may have started', async (t) => {
  const FormData = require('form-data');
  const client = new KolboClient({ apiKey: 'k', apiBase: 'https://example.test/api' });
  const page = (status) => ({ ok: status < 300, status, statusText: '', headers: { get: () => null }, json: async () => JSON.parse('<html>') });
  for (const answer of [() => page(502), () => page(200), () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }]) {
    t.mock.method(global, 'fetch', async () => answer());
    const form = () => { const f = new FormData(); f.append('file', Buffer.from('x'), 'a.png'); return f; };
    const lost = (warns) => (err) => { assert.equal(/may have started/.test(err.message), warns, err.message); assert.equal(Boolean(err.mayHaveStarted), warns); return true; };
    await assert.rejects(client.postMultipart('/v1/media/upload', form()), lost(false));
    await assert.rejects(client.post('/v1/uploads/large', {}), lost(false));
    await assert.rejects(client.postMultipart('/v1/generate/elements', form()), lost(true));
    t.mock.restoreAll();
  }
});

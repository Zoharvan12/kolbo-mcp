'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Throwaway home: never the real key store, never a real browser.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-auth-'));
for (const k of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME']) process.env[k] = home;
for (const k of ['KOLBO_API_KEY', 'KOLBO_API_URL', 'KOLBO_API_BASE', 'KOLBO_PARTNER_PROFILE', 'KOLBO_CALLER_SESSION_ID']) delete process.env[k];
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const auth = require('../src/auth');
const KolboClient = require('../src/client');
const { withLocalRehost } = require('../src/tools/local-rehost');

const apiBase = 'https://example.test/api';
const store = (key) => {
  fs.mkdirSync(path.join(home, 'kolbo'), { recursive: true });
  fs.writeFileSync(path.join(home, 'kolbo', 'auth.json'), JSON.stringify(key ? { kolbo: { type: 'api', key } } : {}));
};
const json = (status, body) => ({ ok: status < 400, status, statusText: '', headers: { get: () => null }, json: async () => body });
const form = { getHeaders: () => ({ 'content-type': 'multipart/form-data; boundary=x' }), getBuffer: () => Buffer.from('x') };

/** Fake API: only `good` keys work; anything else gets the backend's real 401 body. */
function api(t, good, refusal = { message: 'Kolbo sign-in expired. Sign in again.', tokenExpired: true }) {
  const keys = [];
  t.mock.method(global, 'fetch', async (_url, init) => {
    const key = init.headers['X-API-Key'];
    keys.push(key);
    return good.includes(key) ? json(200, { success: true, ok: true }) : json(401, refusal);
  });
  return keys;
}
function login(t, result) {
  const real = auth.browserLogin;
  let count = 0;
  auth.browserLogin = async () => { count++; if (result instanceof Error) throw result; return result; };
  t.after(() => { auth.browserLogin = real; });
  return () => count;
}

test('a new sign-in saved by another Kolbo app is picked up without a restart', async (t) => {
  store('old');
  const keys = api(t, ['new']);
  const logins = login(t, 'unused');
  const client = new KolboClient({ apiBase });
  store('new');
  assert.equal((await client.get('/v1/account/credits')).ok, true);
  assert.deepEqual(keys, ['old', 'new']);
  assert.equal(logins(), 0);
});

test('an upload picks up the new sign-in too', async (t) => {
  store('old');
  const keys = api(t, ['new']);
  login(t, 'unused');
  const client = new KolboClient({ apiBase });
  store('new');
  assert.equal((await client.postMultipart('/v1/media/upload', form)).ok, true);
  assert.deepEqual(keys, ['old', 'new']);
});

test('a dead saved login opens sign-in once and the call goes through', async (t) => {
  store('dead');
  const keys = api(t, ['fresh']);
  const logins = login(t, 'fresh');
  const client = new KolboClient({ apiBase });
  // Two calls at once share one sign-in window.
  const both = await Promise.all([client.get('/v1/account/credits'), client.post('/v1/generate/image', { prompt: 'x' })]);
  assert.ok(both.every((r) => r.ok));
  assert.equal(logins(), 1);
  assert.equal((await client.get('/v1/models')).ok, true);
  assert.equal(keys.at(-1), 'fresh');
});

test('a login made in this process can expire and be renewed', async (t) => {
  store(null);
  const good = ['first'];
  api(t, good);
  let next = 'first';
  const real = auth.browserLogin;
  auth.browserLogin = async () => next;
  t.after(() => { auth.browserLogin = real; });
  const client = new KolboClient({ apiBase });
  assert.equal((await client.get('/v1/models')).ok, true);
  good[0] = next = 'second'; // password change: the first key is revoked
  assert.equal((await client.get('/v1/models')).ok, true);
});

test('the wrapped client of the generate tools shares one login', async (t) => {
  store(null);
  api(t, ['fresh']);
  const logins = login(t, 'fresh');
  const client = new KolboClient({ apiBase });
  const wrapped = withLocalRehost(client);
  await wrapped.get('/v1/models');
  await wrapped.post('/v1/generate/image', { prompt: 'x' });
  assert.equal(logins(), 1);
  assert.equal(client.apiKey, 'fresh');
});

test('a new key that is refused as well is retried once, not looped', async (t) => {
  store('dead');
  const keys = api(t, []);
  const logins = login(t, 'also-dead');
  await assert.rejects(new KolboClient({ apiBase }).get('/v1/models'), /\[KOLBO_AUTH_EXPIRED\]/);
  assert.deepEqual(keys, ['dead', 'also-dead']);
  assert.equal(logins(), 1);
});

test('a status read, which cards repeat on a timer, never opens a browser', async (t) => {
  store('dead');
  api(t, []);
  const logins = login(t, 'fresh');
  const client = new KolboClient({ apiBase });
  await assert.rejects(client.get('/v1/generate/g1/status?include=request'), /\[KOLBO_AUTH_EXPIRED\]/);
  assert.equal(logins(), 0);
});

test('the hosted connector and Kolbo Code never sign in here', async (t) => {
  store('other-account');
  const keys = api(t, ['other-account']);
  const logins = login(t, 'other-account');
  await assert.rejects(new KolboClient({ apiBase, apiKey: 'caller' }).get('/v1/models'), /\[KOLBO_AUTH_EXPIRED\]/);
  await assert.rejects(new KolboClient({ apiBase, apiKey: 'caller', allowBrowserLogin: false }).get('/v1/models'), /\[KOLBO_AUTH_EXPIRED\]/);
  assert.deepEqual(keys, ['caller', 'caller'], 'a caller key is never swapped for the machine login');
  store('dead');
  process.env.KOLBO_CALLER_SESSION_ID = 's1';
  try { await assert.rejects(new KolboClient({ apiBase }).get('/v1/models'), /\[KOLBO_AUTH_EXPIRED\]/); } finally { delete process.env.KOLBO_CALLER_SESSION_ID; }
  assert.equal(logins(), 0);
});

test('a refused KOLBO_API_KEY says where to get a new one', async (t) => {
  store(null);
  api(t, []);
  const logins = login(t, 'fresh');
  process.env.KOLBO_API_KEY = 'env-dead';
  try {
    await assert.rejects(new KolboClient({ apiBase }).get('/v1/models'),
      (e) => /KOLBO_API_KEY/.test(e.message) && /app\.kolbo\.ai\/developer/.test(e.message)
        && /\[KOLBO_AUTH_EXPIRED\]$/.test(e.message) && !/env-dead/.test(e.message));
  } finally { delete process.env.KOLBO_API_KEY; }
  assert.equal(logins(), 0);
});

test('a refused KOLBO_API_KEY never moves the work to another account saved on this computer', async (t) => {
  store('other-account');
  const keys = api(t, ['other-account'], { message: 'Invalid API key', tokenExpired: false });
  process.env.KOLBO_API_KEY = 'typed-key';
  t.after(() => { delete process.env.KOLBO_API_KEY; });
  const typed = new KolboClient({ apiBase });
  for (const attempt of [() => typed.post('/v1/generate/video', { prompt: 'x' }), () => typed.postMultipart('/v1/media/upload', form), () => typed.get('/v1/models')]) {
    await assert.rejects(attempt(), (e) => /The key in KOLBO_API_KEY was refused/.test(e.message) && /\[KOLBO_AUTH_EXPIRED\]$/.test(e.message));
  }
  assert.deepEqual(keys, ['typed-key', 'typed-key', 'typed-key']);
  // Kolbo Code sets the key and the saved login itself, so there a newer login is the same user.
  process.env.KOLBO_CALLER_SESSION_ID = 's1';
  try { assert.equal((await new KolboClient({ apiBase }).get('/v1/models')).ok, true); } finally { delete process.env.KOLBO_CALLER_SESSION_ID; }
  assert.deepEqual(keys.slice(3), ['typed-key', 'other-account']);
});

test('a USD key refusal is not a dead login', async (t) => {
  store('usd-key');
  const keys = api(t, [], { message: 'USD API key is restricted to the developer console API', tokenExpired: false });
  const logins = login(t, 'fresh');
  const client = new KolboClient({ apiBase });
  store('credit-key');
  await assert.rejects(client.get('/v1/models'), /USD API key is restricted/);
  assert.deepEqual(keys, ['usd-key']);
  assert.equal(logins(), 0);
});

test('a 401 from somewhere behind the API does not open a sign-in window', async (t) => {
  store('good');
  api(t, [], { success: false, error: 'Stock provider refused the request' });
  const logins = login(t, 'fresh');
  await assert.rejects(new KolboClient({ apiBase }).get('/v1/stock/search'), /Stock provider/);
  assert.equal(logins(), 0);
});

test('a sign-in nobody approved yet hands over the link, and finishing it makes the next call work', async (t) => {
  store(null);
  const keys = api(t, ['fresh']);
  const link = 'https://example.test/oauth/authorize?state=s1';
  const real = auth.browserLogin;
  t.after(() => { auth.browserLogin = real; });
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  t.after(() => process.off('unhandledRejection', onUnhandled));
  let opened = 0, finish, fail;
  auth.browserLogin = ({ onUrl }) => { opened++; onUrl?.(link); return new Promise((resolve, reject) => { finish = resolve; fail = reject; }); };
  const client = new KolboClient({ apiBase });
  client._loginWaitMs = 30;
  const call = () => Promise.race([client.get('/v1/models'), new Promise((resolve) => setTimeout(resolve, 1000, 'still hanging'))]);
  const pending = (e) => e.code === 'LOGIN_PENDING' && e.message.includes(link) && /click Allow, then ask again/.test(e.message);
  await assert.rejects(call(), pending);
  await assert.rejects(call(), pending, 'a second call joins the same sign-in');
  assert.equal(opened, 1);
  finish('fresh');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await client.get('/v1/models')).ok, true);
  assert.deepEqual(keys, ['fresh']);

  // Refused after every caller gave up: nothing crashes, and the next call starts over.
  client.apiKey = null;
  await assert.rejects(call(), pending);
  fail(new Error('login denied: access_denied'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(unhandled, []);
  await assert.rejects(call(), pending);
  assert.equal(opened, 3);
});

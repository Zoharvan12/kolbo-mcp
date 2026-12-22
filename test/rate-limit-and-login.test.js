'use strict';
// The wait for the per-minute limit and the renewed login live in one request: either may come first.
const test = require('node:test');
const assert = require('node:assert/strict');
const KolboClient = require('../src/client');

function clientFor(t, statuses) {
  const keys = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    keys.push(init.headers['X-API-Key']);
    const status = statuses[keys.length - 1];
    return {
      ok: status === 200, status, statusText: '',
      headers: { get: (name) => (name.toLowerCase() === 'retry-after' && status === 429 ? '0' : null) },
      json: async () => (status === 200 ? { success: true } : { success: false, error: 'no', code: status === 401 ? 'INVALID_API_KEY' : 'RATE_LIMITED' }),
    };
  });
  t.mock.method(KolboClient.prototype, '_tryRefreshKey', function () { this.apiKey = 'new-key'; return true; });
  const client = new KolboClient({ apiBase: 'https://example.test/api', waitOnRateLimit: true, allowBrowserLogin: true });
  client._auth.key = 'old-key';
  client._auth.source = 'store';
  return { client, keys };
}

test('a limit that comes after the login was renewed is waited out with the new key', async (t) => {
  const { client, keys } = clientFor(t, [401, 429, 200]);
  assert.equal((await client.post('/v1/generate/image', {})).success, true);
  assert.deepEqual(keys, ['old-key', 'new-key', 'new-key']);
});

test('a login that ends during the wait is renewed too, and nothing is sent a fourth time', async (t) => {
  const { client, keys } = clientFor(t, [429, 401, 200]);
  assert.equal((await client.post('/v1/generate/image', {})).success, true);
  assert.deepEqual(keys, ['old-key', 'old-key', 'new-key']);
});

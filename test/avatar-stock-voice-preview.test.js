'use strict';
// The API sends the app's own path as preview_url. It opens nowhere outside the app, so it is not a link to hand out.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

test('a stock voice only carries a preview link that opens', async (t) => {
  const voice = (voice_id, preview_url) => ({ voice_id, name: 'Dana', gender: 'f', preview_url });
  const { call, tool } = realServer(t, { 'GET /v1/avatars/stock-voices': { success: true, voices: [
    voice('v1', '/api/avatars/stock-voices/v1/preview'), voice('v2', null), voice('v3', 'https://x.test/v3.mp3'),
  ] } });
  assert.deepEqual(json(await call('list_avatar_stock_voices', {})), [voice('v1', null), voice('v2', null), voice('v3', 'https://x.test/v3.mp3')]);
  assert.match(tool('list_avatar_stock_voices').description, /preview link of the same voice_id in list_voices/);
});

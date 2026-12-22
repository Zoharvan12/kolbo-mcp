'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer } = require('./support/real-server');

test('a voice can be heard before it is picked, also in apps without cards', async (t) => {
  const { call, tool } = realServer(t, { 'GET /v1/voices': { voices: [
    { voice_id: 'v1', name: 'A', provider: 'elevenlabs', preview_url: 'https://media.kolbo.ai/v1.mp3' },
    { voice_id: 'v2', name: 'B', provider: 'google', preview_url: '/voices/b.mp3' },
  ] } });
  const { content } = await call('list_voices');
  assert.match(content[0].text, /v1 — A[\s\S]*preview: https:\/\/media\.kolbo\.ai\/v1\.mp3[\s\S]*v2 — B/);
  assert.doesNotMatch(content[0].text, /preview: \//, 'a path without an address opens nowhere');
  assert.match(tool('list_avatar_stock_voices').description, /preview link of the same voice_id in list_voices/);
});

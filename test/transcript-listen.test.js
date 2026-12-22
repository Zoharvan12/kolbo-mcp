'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tools, fakeApi } = require('./_card');

const run = async (result) => (await tools(fakeApi({
  'POST /v1/transcribe': { generation_id: 'g1', session_id: 's1' },
  '/^GET .v1.generate.g1.status$/': { state: 'completed', result: { text: 'hello', ...result } },
}))('transcribe_audio', { source: 'https://elsewhere.test/a.mp3' })).structuredContent;

test('the finished transcript plays the copy Kolbo hosts, which every card is allowed to load', async () => {
  assert.equal((await run({ audio_url: 'https://media.kolbo.ai/a.mp3' })).audio_url, 'https://media.kolbo.ai/a.mp3');
});

test('without a hosted copy it still offers the source link', async () => {
  assert.equal((await run({})).audio_url, 'https://elsewhere.test/a.mp3');
});

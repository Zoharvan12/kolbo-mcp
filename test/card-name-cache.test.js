'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { voiceInfo, modelInfo } = require('../src/apps');

const VOICES = { voices: [{ voice_id: 'v-1', name: 'Or' }] };
const MODELS = { models: [{ identifier: 'eleven_v4', name: 'ElevenLabs V4', type: ['text_to_speech'] }] };
/** A client whose answers come from `answer(path, how many requests so far)`. */
function client(apiKey, answer = (path) => (path === '/v1/voices' ? VOICES : MODELS), apiBase = 'https://cache.test/' + apiKey) {
  const asked = [];
  return { apiKey, apiBase, asked, request: async (_, path) => { asked.push(path); await new Promise((r) => setImmediate(r)); return answer(path, asked.length); } };
}
const ten = (fn) => Promise.all(Array.from({ length: 10 }, fn));

test('ten speech results read together fetch the voices and the models once', async () => {
  const c = client('burst');
  const names = await ten(async () => [(await voiceInfo(c, 'v-1')).name, (await modelInfo(c, 'eleven_v4')).name]);
  assert.deepEqual(names, Array(10).fill(['Or', 'ElevenLabs V4']));
  assert.deepEqual(c.asked.sort(), ['/v1/models', '/v1/voices']);
});

test('a failed read is not kept, and does not multiply', async () => {
  const down = client('down', () => { throw new Error('API down'); });
  assert.deepEqual(await ten(() => voiceInfo(down, 'v-1')), Array(10).fill(null));
  assert.ok(down.asked.length <= 2, down.asked.length + ' requests to an API that is down');

  // The first caller was cancelled: the ones waiting on it still get their names.
  const blip = client('blip', (_, n) => { if (n === 1) throw new Error('cancelled'); return VOICES; });
  const got = await ten(() => voiceInfo(blip, 'v-1'));
  assert.deepEqual(got.slice(1).map((v) => v && v.name), Array(9).fill('Or'));
  assert.equal((await voiceInfo(blip, 'v-1')).name, 'Or');
  assert.equal(blip.asked.length, 2);
});

test('an account is remembered, but not every account forever', async () => {
  const accounts = Array.from({ length: 1000 }, (_, i) => client('acct-' + i, undefined, 'https://cache.test/shared'));
  for (const c of accounts) await voiceInfo(c, 'v-1');
  for (const c of [accounts[999], accounts[0]]) await voiceInfo(c, 'v-1');
  assert.equal(accounts[999].asked.length, 1, 'a recent account was fetched again');
  assert.equal(accounts[0].asked.length, 2, 'the oldest of 1000 accounts is still in memory');
});

test('one account never sees the voices of another', async () => {
  const mine = client('mine', () => ({ voices: [{ voice_id: 'clone', name: 'My clone' }] }), 'https://cache.test/two');
  const other = client('other', undefined, 'https://cache.test/two');
  assert.equal((await voiceInfo(mine, 'clone')).name, 'My clone');
  assert.equal(await voiceInfo(other, 'clone'), null);
});

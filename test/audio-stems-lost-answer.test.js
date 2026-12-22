'use strict';
// The stems routes answer inline. When the answer is cut off, the server still finishes and charges:
// the error must say so, or the agent simply pays again.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer } = require('./support/real-server');
const KolboClient = require('../src/client');

const TOOLS = [
  ['separate_audio_stems', '/v1/audio/separate'],
  ['clean_dialogue_leftovers', '/v1/audio/clean-dialogue'],
  ['separate_ambience', '/v1/audio/ambience'],
];
const byUrl = { audio_url: 'https://x.test/song.mp3' };
const warns = (err) => {
  assert.match(err.message, /may still finish/);
  assert.match(err.message, /charged/);
  assert.match(err.message, /Audio Studio/);
  assert.match(err.message, /Do NOT call/);
  return true;
};

for (const [name, path] of TOOLS) {
  test(`${name}: a cut-off answer warns about the charge`, async (t) => {
    const gateway = realServer(t, { [`POST ${path}`]: { status: 524, raw: '<html>524: A timeout occurred</html>' } });
    await assert.rejects(gateway.call(name, byUrl), warns);
    assert.equal(gateway.calls.length, 1);
    const cut = realServer(t, { [`POST ${path}`]: { status: 200, raw: '{"success":true,"lay' } });
    await assert.rejects(cut.call(name, byUrl), warns);
    const dropped = realServer(t, { [`POST ${path}`]: () => { throw new TypeError('fetch failed'); } });
    await assert.rejects(dropped.call(name, byUrl), warns);
  });

  test(`${name}: a real failure from the server stays as it is`, async (t) => {
    const refused = realServer(t, { [`POST ${path}`]: { status: 500, body: { success: false, error: 'Could not separate this file' } } });
    await assert.rejects(refused.call(name, byUrl), (err) => err.message === 'Could not separate this file');
    const offline = realServer(t, { [`POST ${path}`]: () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
    await assert.rejects(offline.call(name, byUrl), (err) => /Could not reach Kolbo/.test(err.message) && !/charged/.test(err.message));
    const signedOut = realServer(t, {});
    t.mock.method(KolboClient.prototype, 'post', async () => { throw new Error('Sign in to Kolbo to continue. [KOLBO_AUTH_MISSING]'); });
    await assert.rejects(signedOut.call(name, byUrl), /^Error: Sign in to Kolbo to continue\. \[KOLBO_AUTH_MISSING\]$/);
  });

  test(`${name}: the description says what to do when the chat app gives up first`, (t) => {
    assert.match(realServer(t, {}).tool(name).description, /times out.*Audio Studio/s);
  });
}

test('with a generation_id a repeat is safe, so the message says to call again', async (t) => {
  const { call } = realServer(t, { 'POST /v1/audio/separate': { status: 504, raw: 'gateway' } });
  await assert.rejects(call('separate_audio_stems', { generation_id: 'g1' }), (err) => {
    assert.match(err.message, /may still finish/);
    assert.match(err.message, /again with the same generation_id/);
    assert.doesNotMatch(err.message, /Do NOT/);
    return true;
  });
});

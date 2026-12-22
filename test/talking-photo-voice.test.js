'use strict';
// With avatar_id the API speaks in the avatar's own voice and takes no other one. Asking for another voice
// has to be refused before the paid video, not dropped.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const photo = { photo_url: 'https://x.test/me.jpg', script: 'Hello there' };
const bad = { status: 422, body: { success: false, error: 'Photo could not be read', code: 'BAD_PHOTO' } };
const routes = (scenes = { success: true, scene: { scene_id: 'sc_1' } }) => ({
  'POST /v1/avatars': { success: true, avatar: { avatar_id: 'av_1' } },
  'POST /v1/avatars/av_1/scenes': scenes,
  'POST /v1/avatars/av_1/videos': { success: true, video: { video_id: 'v_1' } },
});

test('another voice for an existing avatar is refused before anything is sent', async (t) => {
  for (const voice of [{ stock_voice_id: 'v9' }, { voice_url: 'https://x.test/voice.mp3' }]) {
    const { call, calls } = realServer(t, routes());
    await assert.rejects(call('talking_photo', { ...photo, avatar_id: 'av_1', ...voice }), (e) => {
      assert.match(e.message, /that avatar's own voice/);
      assert.match(e.message, /update_avatar/);
      assert.doesNotMatch(e.message, /leave (out )?avatar_id|without avatar_id/, 'that would make a second avatar');
      return true;
    });
    assert.deepEqual(calls, []);
  }
});

test('the avatar\'s own voice, a new avatar with a voice, and a recording all still work', async (t) => {
  for (const args of [{ avatar_id: 'av_1' }, { stock_voice_id: 'v9' }, { avatar_id: 'av_1', script: undefined, audio_url: 'https://x.test/me.mp3', stock_voice_id: 'v9' }]) {
    const { call } = realServer(t, routes());
    assert.equal(json(await call('talking_photo', { ...photo, ...args })).video_id, 'v_1');
  }
});

test('the retry the tool itself advises works as advised', async (t) => {
  const { call, calls } = realServer(t, routes((_b, nth) => (nth === 1 ? bad : { success: true, scene: { scene_id: 'sc_1' } })));
  await assert.rejects(call('talking_photo', { ...photo, stock_voice_id: 'v9' }), (e) => {
    assert.match(e.message, /talking_photo again with that avatar_id and without voice_url or stock_voice_id/);
    return true;
  });
  assert.equal(json(await call('talking_photo', { ...photo, avatar_id: 'av_1' })).video_id, 'v_1');
  assert.equal(calls.filter((c) => c.path === '/v1/avatars').length, 1);
});

test('the voice arguments say when they are not accepted', (t) => {
  const { shape } = realServer(t, {}).tool('talking_photo').inputSchema;
  for (const name of ['voice_url', 'stock_voice_id']) assert.match(shape[name].description, /[Nn]ot accepted together with avatar_id/, name);
});

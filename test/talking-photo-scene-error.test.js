'use strict';
// Step one of talking_photo saves an avatar. If step two fails, the agent must learn its id or it makes a second one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const bad = { status: 422, body: { success: false, error: 'Photo could not be read', code: 'BAD_PHOTO' } };
const photo = { photo_url: 'https://x.test/me.jpg', consent: true, audio_url: 'https://x.test/me.mp3' };
const avatar = { success: true, avatar: { avatar_id: 'av_1' } };

test('when the photo step fails the error names the saved avatar, and a retry reuses it', async (t) => {
  const { call, calls } = realServer(t, {
    'POST /v1/avatars': avatar,
    'POST /v1/avatars/av_1/scenes': (_b, nth) => (nth === 1 ? bad : { success: true, scene: { scene_id: 'sc_1' } }),
    'POST /v1/avatars/av_1/videos': { success: true, video: { video_id: 'v_1' } },
  });
  await assert.rejects(call('talking_photo', photo), (e) => {
    assert.match(e.message, /Photo could not be read/);
    assert.match(e.message, /avatar_id av_1 is saved/);
    assert.match(e.message, /talking_photo again with that avatar_id/);
    assert.doesNotMatch(e.message, /undefined/);
    return true;
  });
  assert.equal(json(await call('talking_photo', { ...photo, avatar_id: 'av_1' })).video_id, 'v_1');
  assert.equal(calls.filter((c) => c.path === '/v1/avatars').length, 1);
});

test('an avatar the caller already had is not presented as newly saved', async (t) => {
  const { call } = realServer(t, { 'POST /v1/avatars/av_9/scenes': bad });
  await assert.rejects(call('talking_photo', { ...photo, avatar_id: 'av_9' }), (e) => {
    assert.match(e.message, /Photo could not be read/);
    assert.doesNotMatch(e.message, /saved/);
    return true;
  });
});

test('when only the video step fails both ids are named, as before', async (t) => {
  const { call } = realServer(t, {
    'POST /v1/avatars': avatar,
    'POST /v1/avatars/av_1/scenes': { success: true, scene: { scene_id: 'sc_1' } },
    'POST /v1/avatars/av_1/videos': { status: 409, body: { success: false, error: 'Another video is running', code: 'BUSY' } },
  });
  await assert.rejects(call('talking_photo', photo), /avatar_id av_1 and scene_id sc_1 are saved: retry with create_avatar_video mode photo/);
});

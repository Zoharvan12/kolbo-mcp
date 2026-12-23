'use strict';
// Some masters (10-bit HEVC) do not decode in a browser. The API makes an H.264 copy
// AFTER the generation completes and lists it in playback_urls. The card must play the
// copy and keep the master for Download.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const MASTER = 'https://media.kolbo.ai/v1-hevc.mp4', COPY = 'https://media.kolbo.ai/v1-h264.mp4';
const completed = (id, copies) => ({ success: true, generation_id: id, state: 'completed', result: { urls: [`https://media.kolbo.ai/${id}-hevc.mp4`], model: 'seedance-2-5', ...(copies ? { playback_urls: copies } : {}) } });
const submit = (n = { i: 0 }) => ({ 'POST /v1/generate/video': () => ({ success: true, generation_id: 'v' + (++n.i), session_id: 's1' }) });

test('the status tool hands the playable copy to the card, in line with the kept urls', async () => {
  const call = tools(fakeApi({
    'GET /v1/generate/v1/status': completed('v1', [COPY]),
    'GET /v1/generate/v2/status': completed('v2'),
    'GET /v1/generate/v3/status': { success: true, generation_id: 'v3', state: 'completed', result: { urls: ['https://provider.example/a.mp4', MASTER], playback_urls: ['https://provider.example/a-copy.mp4', COPY] } },
  }));
  assert.deepEqual((await call('get_generation_status', { generation_id: 'v1' })).structuredContent.playback_urls, [COPY]);
  const third = (await call('get_generation_status', { generation_id: 'v3' })).structuredContent;
  assert.deepEqual([third.urls, third.playback_urls], [[MASTER], [COPY]]);
  // Absent, not empty: the live card merges this payload over what it has.
  assert.ok(!('playback_urls' in (await call('get_generation_status', { generation_id: 'v2' })).structuredContent));
  const many = (await call('get_generation_status', { generation_ids: ['v1', 'v2'] })).structuredContent.items;
  assert.deepEqual(many.map((it) => it.playback_urls), [[COPY], undefined]);
});

test('a video that does not play is replaced by its copy, and stays that way when reopened', async () => {
  const call = tools(fakeApi({ ...submit(), 'GET /v1/generate/v1/status': (p, b, nth) => completed('v1', nth > 1 ? [COPY] : null) }));
  const card = mount({ call });
  const first = await call('generate_video', { prompt: 'a lake', model: 'seedance-2-5' });
  await card.deliver(first);
  await card.pass(1000);
  assert.ok(card.html('stage').includes(`src="${MASTER}"`));
  await card.pass(60000);
  assert.equal(card.calls.length, 1, 'a clip that plays costs no extra read');

  const video = card.el('main-video');
  await card.unplayable(video);
  assert.equal(card.calls.length, 2);
  assert.equal(video.getAttribute('src'), COPY);
  assert.equal(video.getAttribute('data-unplayable'), null, 'the "cannot play" note must go');
  assert.equal(card.el('pl-expand').getAttribute('data-peek'), COPY);
  assert.equal(card.el('pl-expand').getAttribute('data-peek-dl'), MASTER, 'the lightbox must still download the original');
  await card.click('btn-download');
  assert.ok(decodeURIComponent(card.links[0]).endsWith(MASTER), 'Download must give the original, got ' + card.links[0]);

  const again = mount({ call, storage: card.storage });
  await again.deliver(first);
  assert.ok(again.html('stage').includes(`src="${COPY}"`));
  assert.equal(again.calls.length, 0);
});

test('without a copy the note stays, after one read', async () => {
  const call = tools(fakeApi({ ...submit(), 'GET /v1/generate/v1/status': completed('v1') }));
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompt: 'a lake', model: 'seedance-2-5' }));
  await card.pass(1000);
  await card.unplayable(card.el('main-video'));
  await card.pass(60000);
  assert.equal(card.calls.length, 2);
  assert.equal(card.el('main-video').getAttribute('data-unplayable'), '1');
});

test('a finished set plays the copies and downloads the originals', async () => {
  const call = tools(fakeApi({ ...submit(), 'GET /v1/generate/v1/status': completed('v1', [COPY]), 'GET /v1/generate/v2/status': completed('v2') }));
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompts: ['a lake', 'a hill'], model: 'seedance-2-5' }));
  await card.pass(1000);
  assert.ok(card.html('stage').includes(`src="${COPY}"`), card.html('stage'));
  assert.ok(card.html('stage').includes(`data-dl="${MASTER}"`) && !card.html('stage').includes(`data-dl="${COPY}"`));
});

test('every video tool reports the copy (text apps)', async () => {
  const frame = 'https://media.kolbo.ai/a.png', clip = 'https://media.kolbo.ai/a.mp4';
  for (const [name, args] of Object.entries({
    generate_video: { prompt: 'a lake' },
    generate_elements: { prompt: 'a lake', reference_images: [frame] },
    generate_first_last_frame: { prompt: 'a lake', first_frame_url: frame, last_frame_url: frame },
    generate_lipsync: { source: clip, audio: 'https://media.kolbo.ai/a.mp3' },
    generate_video_from_video: { prompt: 'a lake', source_video: clip },
  })) {
    const call = tools(fakeApi({ '/^POST /v1/generate/': { success: true, generation_id: 'v1' }, 'GET /v1/generate/v1/status': completed('v1', [COPY]) }), {});
    const out = await call(name, { model: 'seedance-2-5', ...args });
    assert.ok(out.structuredContent, name + ': ' + out.content[0].text);
    assert.deepEqual(JSON.parse(out.content[0].text).playback_urls, [COPY], name);
    assert.deepEqual(out.structuredContent.playback_urls, [COPY], name);
  }
});

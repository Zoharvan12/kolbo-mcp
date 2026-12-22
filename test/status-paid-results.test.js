'use strict';
// Card hosts give the model structuredContent and drop the text block, so every part of
// a paid result has to be in it. Shapes: kolbo-api src/modules/sdk/controller.js extractResult.
const test = require('node:test');
const assert = require('node:assert/strict');
const { tools, fakeApi, mount } = require('./_card');

const midi = { instruments: [{ name: 'Piano', notes: [{ pitch: 60, start: 0, end: 1, velocity: 0.8 }] }] };
const RESULTS = {
  midi: ['music', { urls: [], midi_data: midi, operation: 'midi' }],
  song: ['music', { urls: ['https://media.kolbo.ai/a.mp3'], lyrics: 'la la la', song_id: 'song-77', wav_url: 'https://media.kolbo.ai/a.wav', video_url: 'https://media.kolbo.ai/a-video.mp4' }],
  lipsync: ['lipsync', { urls: ['https://media.kolbo.ai/lip.mp4'], speaker_face_rejected: true, warning: 'The chosen speaker face was not usable.', subtitles_url: 'https://media.kolbo.ai/he.srt', source_subtitles_url: 'https://media.kolbo.ai/en.srt' }],
  master: ['global_video_edit', { urls: ['https://media.kolbo.ai/b.mp4'], download_url: 'https://media.kolbo.ai/master.mov' }],
  rigged: ['three_d', { urls: ['https://media.kolbo.ai/m.glb'], rigging: { glb: 'https://media.kolbo.ai/rig.glb' }, animation: { glb: 'https://media.kolbo.ai/run.glb' }, files: { stl: 'https://media.kolbo.ai/m.stl' }, texture_files: [{ normal: 'https://media.kolbo.ai/n.png' }] }],
  chat: ['chat', { content: 'The answer is a lighthouse.' }],
  transcript: ['transcription', { text: 'hello world', srt_url: 'https://media.kolbo.ai/t.srt', txt_url: 'https://media.kolbo.ai/t.txt', word_by_word_srt_url: 'https://media.kolbo.ai/w.srt' }],
};
const api = () => fakeApi({
  '/^GET \\/v1\\/generate\\/.*\\/status$/': (path) => {
    const [type, result] = RESULTS[path.split('/')[3]] || [];
    return type
      ? { success: true, state: 'completed', type, credits_used: 5, result: { model: 'm', ...result } }
      : { success: true, state: 'failed', type: 'video', error: 'Blocked', failure: { category: 'content_policy', retryable: false } };
  },
});
const leaves = (v) => (v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : [v]);
function assertHas(structured, id) {
  const seen = leaves(structured);
  for (const value of leaves(RESULTS[id][1])) if (value !== 'midi') assert.ok(seen.includes(value), `${id}: ${JSON.stringify(value)} never reaches the model`);
}

for (const id of Object.keys(RESULTS)) {
  test(`a finished ${id} job checked alone keeps every part of its result`, async () => {
    const { structuredContent } = await tools(api())('get_generation_status', { generation_id: id });
    assertHas(structuredContent, id);
    assert.equal(structuredContent.result, undefined, 'a live card would read `result` instead of this payload');
    assert.match(structuredContent._hint, /FINAL state/);
  });
}

test('several jobs checked together each keep every part of their result', async () => {
  const ids = [...Object.keys(RESULTS), 'refused'];
  const { structuredContent: s } = await tools(api())('get_generation_status', { generation_ids: ids });
  Object.keys(RESULTS).forEach((id) => assertHas(s.items.find((it) => it.id === id), id));
  assert.deepEqual(s.items.at(-1).failure, { category: 'content_policy', retryable: false });
  assert.equal(s.all_done, true);
  assert.match(s._hint, /do NOT poll again/);
});

test('the live card still draws the media, not the extra keys', async () => {
  const call = tools(api());
  const card = mount({ call });
  await card.deliver({ structuredContent: { phase: 'generating', widget: 'generation', tool: 'generate_lipsync', kind: 'video', generation_id: 'lipsync', model: 'm', poll_tool: 'get_generation_status' } });
  await card.pass(10000);
  assert.match(card.html('stage'), /lip\.mp4/);
});

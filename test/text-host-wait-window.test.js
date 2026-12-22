'use strict';
// A text host gives up on a call after about three minutes and then cancels the paid jobs
// it was waiting for. Every generation tool must hand back the job id before that.
const test = require('node:test');
const assert = require('node:assert/strict');

const polling = require('../src/polling');
const windows = [];
polling.pollUntilDone = async (_client, id, { timeout }) => { // before the tools load it
  windows.push(timeout);
  throw new polling.PollingTimeoutError(id, timeout);
};
const { registerGenerateTools } = require('../src/tools/generate');

const LIMIT = 150000;
const IMG = 'https://media.kolbo.ai/a.png', CLIP = 'https://media.kolbo.ai/a.mp4', VOICE = 'https://media.kolbo.ai/a.mp3';
const items = ['x', 'y'].map((prompt) => ({ prompt, image_url: IMG }));
const LONG = { // the sets Kobi Act waits for to the end
  'creative director, videos': ['generate_creative_director', { prompt: 'x', model: 'm', workflow_type: 'video' }, 1800000],
  'creative director, images': ['generate_creative_director', { prompt: 'x', model: 'm' }, 600000],
  'image to video, several': ['generate_video_from_image', { items, model: 'm' }, 900000],
};
const CALLS = {
  ...LONG,
  image: ['generate_image', { prompt: 'x', model: 'm' }],
  'several images': ['generate_image', { prompts: ['x', 'y'], model: 'm' }],
  edit: ['generate_image_edit', { prompt: 'x', source_images: [IMG], model: 'm' }],
  video: ['generate_video', { prompt: 'x', model: 'm' }],
  'several videos': ['generate_video', { prompts: ['x', 'y'], model: 'm' }],
  'image to video': ['generate_video_from_image', { prompt: 'x', image_url: IMG, model: 'm' }],
  elements: ['generate_elements', { prompt: 'x', reference_images: [IMG], model: 'm' }],
  'first and last frame': ['generate_first_last_frame', { prompt: 'x', first_frame: IMG, last_frame: IMG, model: 'm' }],
  'video to video': ['generate_video_from_video', { prompt: 'x', source_video: CLIP, model: 'm' }],
  lipsync: ['generate_lipsync', { source: CLIP, audio: VOICE, model: 'm' }],
  music: ['generate_music', { prompt: 'x', model: 'm' }],
  speech: ['generate_speech', { text: 'x', voice: 'v' }],
  sound: ['generate_sound', { prompt: 'x', model: 'm' }],
  '3d': ['generate_3d', { prompt: 'x', model: 'm' }],
  transcript: ['transcribe_audio', { source: VOICE }],
  'voice change': ['change_voice', { audio_url: VOICE, target_audio_url: VOICE }],
};

function handlers(clientName) {
  const out = {};
  const client = {
    get: async () => ({ success: true, state: 'processing', models: [], voices: [], scenes: [] }),
    post: async () => ({ generation_id: 'g', session_id: 's' }),
    postMultipart: async () => ({ generation_id: 'g', session_id: 's' }),
  };
  const server = { tool(name, ...args) { out[name] = args.at(-1); }, server: { getClientVersion: () => ({ name: clientName }), getClientCapabilities: () => ({}) } };
  registerGenerateTools(server, client, { apps: false });
  return out;
}

for (const [label, [tool, args]] of Object.entries(CALLS)) {
  test(`${label}: a text host has its job id back within ${LIMIT / 1000} seconds`, async () => {
    windows.length = 0;
    const out = await handlers('cursor')[tool](args);
    assert.ok(windows.length, 'the tool waited');
    assert.ok(Math.max(...windows) <= LIMIT, `it waits up to ${Math.max(...windows) / 1000} seconds`);
    assert.match(out.content[0].text, /"generation_id": "g"/);
  });
}

for (const [label, [tool, args, long]] of Object.entries(LONG)) {
  test(`${label}: Kobi Act, which allows 32 minutes, still gets the finished set in one call`, async () => {
    for (const name of ['kobi-act', 'kobi-act-direct', 'kobi-agent']) {
      windows.length = 0;
      await handlers(name)[tool](args);
      assert.equal(Math.max(...windows), long);
    }
  });
}

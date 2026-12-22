'use strict';
// A remote app that cannot draw cards gets the same submit answer as one that can. The
// note in it must not leave the assistant believing a card will deliver the result.
const test = require('node:test');
const assert = require('node:assert/strict');
const { tools, fakeApi } = require('./_card');

const note = (out) => JSON.parse(out.content[0].text)._widget_note;
const says = (tool) => `If this app does not show Kolbo cards, call ${tool} once with wait=true and give the user the link; if it is still processing, say so and check again when asked.`;

test('the submit note tells an app without cards how to deliver the result', async () => {
  const call = tools(fakeApi({
    'POST /v1/generate/video': { success: true, generation_id: 'v1' },
    'POST /v1/generate/creative-director': { success: true, generation_id: 'c1' },
    'POST /v1/transcribe': { success: true, generation_id: 't1' },
  }));
  const video = note(await call('generate_video', { prompt: 'a lake', model: 'veo-3' }));
  assert.ok(video.includes(says('get_generation_status')), video);
  const set = note(await call('generate_creative_director', { prompt: 'a launch', scene_count: 2 }));
  assert.ok(set.includes(says('get_creative_director_status')), set);
  assert.ok(!set.includes('get_generation_status'), 'Creative Director has its own status tool: ' + set);
  const speech = note(await call('transcribe_audio', { source: 'https://media.kolbo.ai/a.mp3' }));
  assert.ok(speech.includes(says('get_generation_status')), speech);
});

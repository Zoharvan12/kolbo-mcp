'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

// A status check of running jobs, followed by its card until they finish.
async function follow(results) {
  let done = false;
  const call = tools(fakeApi({ '/^GET /v1/generate/[^/]+/status$/': (path) => {
    const id = path.split('/')[3];
    const { type, credits_used, ...result } = results[id];
    return { success: true, generation_id: id, type, state: done ? 'completed' : 'processing', ...(done ? { credits_used, result } : {}) };
  } }));
  const args = { generation_ids: Object.keys(results) };
  const card = mount({ call });
  await card.input('get_generation_status', args);
  await card.deliver(await call('get_generation_status', args));
  const running = card.text('chips');
  done = true;
  await card.pass(20000);
  return { card, running, finished: card.text('chips') };
}
const spoken = (text) => ({ type: 'transcription', credits_used: 5, text });
const picture = { type: 'image', credits_used: 5, urls: ['https://media.kolbo.ai/a.png'] };

test('finished transcripts are not called videos', async () => {
  const { running, finished } = await follow({ a: spoken('one'), b: spoken('two') });
  assert.match(running, /2 items/);
  assert.match(finished, /2 items/);
  assert.doesNotMatch(finished, /video/);
});

test('every finished job counts in the credits the assistant is told', async () => {
  assert.match((await follow({ a: spoken('one'), b: picture })).card.contexts[0], /Credits used: 10/);
  assert.match((await follow({ a: spoken('one'), b: spoken('two') })).card.contexts[0], /Credits used: 10/);
});

test('running jobs checked by id are named by their type', async () => {
  const clip = { type: 'video', urls: ['https://media.kolbo.ai/a.mp4'] };
  assert.match((await follow({ a: clip, b: clip })).running, /2 videos/);
  const call = tools(fakeApi({ '/^GET /v1/generate/[^/]+/status$/': { success: true, generation_id: 'a', type: 'video', state: 'processing' } }));
  assert.equal((await call('get_generation_status', { generation_id: 'a' })).structuredContent.items[0].type, 'video');
});

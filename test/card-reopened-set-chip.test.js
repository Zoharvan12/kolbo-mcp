'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const mp4 = (id) => `https://media.kolbo.ai/${id}.mp4`;
/** A set of clips that ends in `states`, then the same chat opened again with the same storage. */
async function liveAndReopened(states) {
  const ids = Object.keys(states);
  let sent = 0;
  const call = tools(fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: ids[sent++], session_id: 's1' }),
    '/^GET /v1/generate/[^/]+/status$/': (path) => {
      const id = path.split('/')[3];
      return { success: true, generation_id: id, state: states[id], ...(states[id] === 'completed' ? { result: { urls: [mp4(id)] } } : { error: 'Refused.' }) };
    },
  }));
  const submit = await call('generate_video', { prompts: ids.map((id) => 'clip ' + id), model: 'veo-3' });
  const live = mount({ call });
  await live.deliver(submit);
  await live.pass(1000);
  const again = mount({ call, storage: live.storage });
  await again.deliver(submit);
  assert.equal(again.calls.length, 0, 'the finished set is remembered');
  return [live, again];
}

test('a set that partly failed still says so at the top when the chat is opened again', async () => {
  for (const card of await liveAndReopened({ v1: 'completed', v2: 'failed' })) assert.equal(card.chip(), '1 failed');
  for (const card of await liveAndReopened({ v1: 'completed', v2: 'failed', v3: 'cancelled', v4: 'cancelled' })) assert.equal(card.chip(), '1 failed, 2 cancelled');
  for (const card of await liveAndReopened({ v1: 'completed', v2: 'completed' })) assert.equal(card.chip(), '');
});

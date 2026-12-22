'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi, httpError } = require('./_card');

const mp4 = (id) => `https://media.kolbo.ai/${id}.mp4`;
// A set of four clips; `state` is what the API holds, `refuse` the ids it will not cancel.
async function running(state, refuse = []) {
  let sent = 0;
  const ids = Object.keys(state);
  const call = tools(fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: ids[sent++], session_id: 's1' }),
    '/^POST /v1/generate/[^/]+/cancel$/': (path) => {
      const id = path.split('/')[3];
      if (state[id] !== 'processing' || refuse.includes(id)) throw httpError(409, `Cannot cancel a ${state[id]} generation`);
      state[id] = 'cancelled';
      return { success: true, credits_refunded: 10 };
    },
    '/^GET /v1/generate/[^/]+/status$/': (path) => {
      const id = path.split('/')[3];
      return { success: true, generation_id: id, state: state[id], ...(state[id] === 'completed' ? { result: { urls: [mp4(id)] } } : {}) };
    },
  }));
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompts: ids.map((id) => 'clip ' + id), model: 'veo-3' }));
  await card.pass(1000);
  await card.click('stop-btn'); // asks
  await card.click('stop-btn'); // confirms
  return card;
}

test('stopping a set keeps the clips that were already finished', async () => {
  const card = await running({ v1: 'completed', v2: 'completed', v3: 'processing', v4: 'processing' });
  await card.pass(20000);
  assert.ok(card.html('stage').includes(mp4('v1')) && card.html('stage').includes(mp4('v2')), card.text('stage'));
  assert.equal(card.chip(), '2 cancelled');
  const told = card.contexts.find((c) => /cancelled/.test(c));
  assert.ok(/v3, v4/.test(told) && !/v1|v2/.test(told), 'wrong ids told to the assistant: ' + told);
});

test('a clip that could not be cancelled is still followed to its end', async () => {
  const state = { v1: 'completed', v2: 'processing', v3: 'processing' };
  const card = await running(state, ['v2']);
  await card.pass(10000);
  assert.equal(card.chip(), 'Generating');
  state.v2 = 'completed';
  await card.pass(20000);
  assert.ok(card.html('stage').includes(mp4('v2')));
  assert.equal(card.chip(), '1 cancelled');
});

test('a set cancelled as a whole shows Cancelled, and the button stays put', async () => {
  const card = await running({ v1: 'processing', v2: 'processing' });
  assert.equal(card.chip(), 'Cancelled');
  assert.match(card.text('stage'), /20 credits refunded/);
  await card.pass(30000); // the "are you sure" timer must not bring Stop back
  assert.doesNotMatch(card.text('actions'), /Stop/);
  assert.match(card.text('actions'), /Try Again/);
  assert.equal(card.calls.filter((c) => c.name === 'get_generation_status').length, 1);
});

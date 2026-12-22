'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi, httpError } = require('./_card');

const WHY = 'This MiniMax generation is already rendering and can no longer be cancelled.';
const png = 'https://media.kolbo.ai/a.png';
/** Clips in `state`; the server refuses to stop the ones in `refuse`. Returns the card after a confirmed Stop. */
async function stop(state, refuse) {
  const ids = Object.keys(state);
  let sent = 0;
  const call = tools(fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: ids[sent++], session_id: 's1' }),
    '/^POST /v1/generate/[^/]+/cancel$/': (path) => {
      const id = path.split('/')[3];
      if (state[id] === 'completed') throw httpError(409, 'Cannot cancel a completed generation [CANNOT_CANCEL]');
      if (refuse[id]) throw refuse[id];
      state[id] = 'cancelled';
      return { success: true, credits_refunded: 10 };
    },
    '/^GET /v1/generate/[^/]+/status$/': (path) => {
      const id = path.split('/')[3];
      return { success: true, state: state[id], ...(state[id] === 'completed' ? { result: { urls: [png] } } : {}) };
    },
  }));
  const card = mount({ call });
  await card.deliver(await call('generate_video', { ...(ids.length > 1 ? { prompts: ids } : { prompt: 'a fox' }), model: 'veo-3' }));
  await card.pass(1000);
  await card.click('stop-btn'); // asks
  await card.click('stop-btn'); // confirms
  return card;
}

test('a Stop the server refused says why, and the card keeps following the job', async () => {
  const state = { v1: 'processing' };
  const card = await stop(state, { v1: httpError(409, WHY + ' [CANNOT_CANCEL]') });
  assert.equal(card.text('actions'), 'Stop Could not stop it: ' + WHY);
  assert.equal(card.chip(), 'Generating');
  await card.click('stop-btn');
  assert.doesNotMatch(card.text('actions'), /Could not/, 'the next try starts clean');
  await card.click('stop-keep');
  assert.equal(card.text('actions'), 'Stop');
  state.v1 = 'completed';
  await card.pass(20000);
  assert.ok(card.html('stage').includes(png));
});

test('a Stop with no reason, or one written for the assistant, still says it did not work', async () => {
  for (const err of [httpError(409, 'Request timed out after 30s: POST /v1/generate/v1/cancel. Raise KOLBO_HTTP_TIMEOUT_MS'), httpError(500, '')]) {
    const card = await stop({ v1: 'processing' }, { v1: err });
    assert.equal(card.text('actions'), 'Stop Could not stop it. It may still be running.');
  }
});

test('on a set only a clip that keeps running is mentioned', async () => {
  const some = await stop({ v1: 'completed', v2: 'processing', v3: 'processing' }, { v2: httpError(409, WHY) });
  assert.equal(some.text('actions'), 'Stop Could not stop all of them: ' + WHY);
  const rest = await stop({ v1: 'completed', v2: 'processing' }, {});
  assert.doesNotMatch(rest.text('actions'), /Could not/);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const ID = '6af000000000000000000009';
const CD = 'get_creative_director_status';
const img = (n) => `https://media.kolbo.ai/scene-${n}.png`;
const args = { prompt: 'a launch campaign', scene_count: 3, model: 'nano-banana-2' };
// What the API holds. A stopped set reads "cancelled", and a scene that was still running stays on "processing".
function setup(statuses) {
  const now = { state: 'processing' };
  const call = tools(fakeApi({
    'POST /v1/generate/creative-director': { success: true, generation_id: ID, session_id: 's1' },
    [`POST /v1/generate/${ID}/cancel`]: () => { now.state = 'cancelled'; return { success: true, credits_refunded: 4 }; },
    [`GET /v1/generate/creative-director/${ID}/status`]: () => ({ success: true, generation_id: ID, state: now.state, scenes: statuses.map((status, i) => ({
      scene_number: i + 1, title: `Beat ${i + 1}`, status, ...(status === 'completed' ? { image_urls: [img(i + 1)] } : {}), ...(status === 'failed' ? { error: 'Refused.' } : {}) })) }),
  }));
  return { call, now };
}
async function stopped(statuses) {
  const { call } = setup(statuses);
  const submit = await call('generate_creative_director', args);
  const card = mount({ call });
  await card.deliver(submit);
  await card.pass(1000);
  await card.click('stop-btn'); // asks
  await card.click('stop-btn'); // confirms
  return { card, call, submit };
}

test('Stop on a Creative Director set keeps the scenes that were finished', async () => {
  const { card, call, submit } = await stopped(['completed', 'failed', 'processing', 'pending']);
  assert.ok(card.html('stage').includes(img(1)), card.text('stage'));
  assert.equal(card.chip(), '1 failed, 2 cancelled');
  assert.match(card.text('stage'), /Beat 1[\s\S]*failed Refused\. Beat 2[\s\S]*cancelled Beat 3[\s\S]*cancelled Beat 4/);
  assert.match(card.text('refused'), /4 credits refunded/);
  assert.doesNotMatch(card.text('actions'), /Stop/);
  assert.equal(card.contexts.length, 1);
  assert.ok(card.contexts[0].includes('The user cancelled generation ' + ID) && card.contexts[0].includes(img(1)), 'the assistant did not get the finished picture: ' + card.contexts[0]);
  const calls = card.calls.length;
  await card.pass(60000);
  assert.equal(card.calls.length, calls, 'a stopped set is not polled');

  for (const storage of [card.storage, new Map()]) { // the chat opened again, here and in another browser
    const again = mount({ call, storage });
    await again.deliver(submit);
    await again.pass(1000);
    assert.ok(again.html('stage').includes(img(1)), again.text('stage'));
    assert.equal(again.chip(), '1 failed, 2 cancelled');
    assert.deepEqual(again.contexts, [], 'the assistant heard about it when it happened');
  }
});

test('Stop before any scene was finished still reads Cancelled, with the refund', async () => {
  const { card } = await stopped(['processing', 'pending']);
  assert.equal(card.chip(), 'Cancelled');
  assert.equal(card.text('stage'), 'Generation cancelled. 4 credits refunded.');
  assert.equal(card.contexts.length, 1);
});

test('a status check of a stopped set does not turn into a running card', async () => {
  const { call, now } = setup(['completed', 'processing']);
  now.state = 'cancelled';
  const status = await call(CD, { generation_id: ID });
  // An older server passes the unfinished scene on as "processing".
  status.structuredContent.items[1].state = 'processing';
  const card = mount({ call });
  await card.deliver(status);
  await card.pass(30000);
  assert.deepEqual(card.calls, [], 'a scene is not a generation: its id cannot be checked');
  assert.ok(card.html('stage').includes(img(1)));
  assert.match(card.text('stage'), /cancelled Beat 2/);
});

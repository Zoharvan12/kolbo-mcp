'use strict';
// After a Stop the API keeps the scenes it never finished on "processing". Nothing will finish them any more:
// the answer has to say cancelled, or its card goes live and checks ids that do not exist.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const SET = '6af000000000000000000009';
const DONE = 'https://media.kolbo.ai/scene-1.png';
const WHY = 'The prompt was blocked.';
const answer = (state) => ({ success: true, generation_id: SET, type: 'creative_director', state, scenes: [
  { scene_number: 1, status: 'completed', title: 'Wide', image_urls: [DONE] },
  { scene_number: 2, status: 'processing', title: 'Close', progress: 10 },
  { scene_number: 3, status: 'pending', title: 'Top' },
  { scene_number: 4, status: 'failed', title: 'Night', error: WHY },
] });
const setup = (state) => tools(fakeApi({ [`/^GET /v1/generate/(creative-director/)?${SET}/status$/`]: answer(state) }));
const args = { generation_id: SET };

test('in a stopped set the scenes that never finished read cancelled, and a failed one stays failed', async () => {
  for (const tool of ['get_creative_director_status', 'get_generation_status']) {
    const { structuredContent: s } = await setup('cancelled')(tool, args);
    assert.deepEqual(s.items.map((it) => it.state), ['completed', 'cancelled', 'cancelled', 'failed'], tool);
    assert.deepEqual(s.scenes.map((it) => it.status), ['completed', 'cancelled', 'cancelled', 'failed'], tool);
    assert.equal(s.items[3].error, WHY);
  }
  const { structuredContent: running } = await setup('processing')('get_creative_director_status', args);
  assert.deepEqual(running.items.map((it) => it.state), ['completed', 'processing', 'pending', 'failed']);
});

test('the card of a stopped set shows the finished picture and checks nothing', async () => {
  const call = setup('cancelled');
  const card = mount({ call });
  await card.input('get_creative_director_status', args);
  await card.deliver(await call('get_creative_director_status', args));
  await card.pass(60000);
  assert.deepEqual(card.calls, []);
  assert.notEqual(card.chip(), 'Generating');
  assert.ok(card.html('stage').includes(`src="${DONE}"`));
  assert.equal((card.text('stage').match(/cancelled/g) || []).length, 2);
});

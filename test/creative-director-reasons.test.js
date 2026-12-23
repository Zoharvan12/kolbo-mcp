'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const ID = '6af000000000000000000001';
const WHY = 'The prompt was blocked: a real public figure.';
const scene = (n, status) => ({ scene_number: n, status, title: `Beat ${n}`, ...(status === 'completed' ? { image_urls: [`https://media.kolbo.ai/${n}.png`] } : {}), ...(status === 'failed' ? { error: WHY } : {}) });
function setup(state, statuses, options) {
  return tools(fakeApi({
    'POST /v1/generate/creative-director': { success: true, generation_id: ID, session_id: 's1' },
    [`GET /v1/generate/creative-director/${ID}/status`]: { success: true, generation_id: ID, state, scenes: statuses.map((s, i) => scene(i + 1, s)), ...(state === 'failed' ? { error: 'Creative Director generation failed' } : {}) },
  }), options);
}
const text = (r) => JSON.parse(r.content[0].text);

test('a failed or cancelled batch is reported as final, with the reason, waiting or not', async () => {
  for (const wait of [false, true]) {
    const failed = await setup('failed', ['failed', 'failed'])('get_creative_director_status', { generation_id: ID, wait });
    const t = text(failed);
    assert.equal(t.state, 'failed');
    assert.doesNotMatch(t._hint, /Still running|call get_creative_director_status again/);
    assert.equal(t.scenes[0].error, WHY);
    assert.ok(t.error.includes(WHY));
    assert.ok(failed.structuredContent.error.includes(WHY));
    assert.equal(failed.structuredContent.items[1].error, WHY);

    const cancelled = text(await setup('cancelled', ['completed', 'cancelled'])('get_creative_director_status', { generation_id: ID, wait }));
    assert.equal(cancelled.state, 'cancelled');
    assert.doesNotMatch(cancelled._hint, /Still running/);
  }
  assert.match(text(await setup('processing', ['processing'])('get_creative_director_status', { generation_id: ID }))._hint, /Still running/);
});

test('generate_creative_director names the scenes that failed and why (text apps)', async () => {
  const args = { prompt: 'campaign', scene_count: 2, model: 'nano-banana-2' };
  const some = text(await setup('completed', ['completed', 'failed'], {})('generate_creative_director', args));
  assert.deepEqual(some.scenes.map((s) => s.scene_number), [1], 'scenes stays the finished ones');
  assert.deepEqual(some.failed_scenes, [{ scene_number: 2, title: 'Beat 2', error: WHY }]);
  assert.equal(text(await setup('completed', ['completed'], {})('generate_creative_director', args)).failed_scenes, undefined);
  const none = await setup('failed', ['failed', 'failed'], {})('generate_creative_director', args);
  assert.ok(none.isError && none.content[0].text.includes(WHY));
});

test('the card shows the reason of a failed scene and of a failed batch', async () => {
  for (const [state, statuses] of [['completed', ['completed', 'failed']], ['failed', ['failed', 'failed']]]) {
    const call = setup(state, statuses);
    const card = mount({ call });
    await card.deliver(await call('generate_creative_director', { prompt: 'campaign', scene_count: 2, model: 'nano-banana-2' }));
    await card.pass(1000);
    assert.ok(card.text('stage').includes(WHY), card.text('stage'));
    assert.ok(card.contexts[0].includes(WHY), 'the assistant was not told: ' + card.contexts[0]);
  }
});

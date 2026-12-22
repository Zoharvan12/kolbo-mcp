'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const setup = (options) => tools(fakeApi({
  'POST /v1/generate/image': (p, b, nth) => ({ success: true, generation_id: 'i' + nth, poll_interval_hint: 1 }),
  '/^GET /v1/generate/i[0-9]/status$/': (p) => (/i1/.test(p)
    ? { success: true, state: 'cancelled' }
    : { success: true, state: 'completed', result: { urls: ['https://media.kolbo.ai/i.png'] } }),
}), options);

test('a cancelled job reads as cancelled whether or not the caller waits', async () => {
  const call = setup();
  for (const wait of [false, true]) {
    const one = await call('get_generation_status', { generation_id: 'i1', wait });
    assert.equal(JSON.parse(one.content[0].text).state, 'cancelled', 'wait=' + wait);
    assert.equal(one.structuredContent.state, 'cancelled');
    const two = await call('get_generation_status', { generation_ids: ['i1', 'i2'], wait });
    assert.deepEqual(JSON.parse(two.content[0].text).generations.map((g) => g.state), ['cancelled', 'completed'], 'wait=' + wait);
    assert.equal(JSON.parse(two.content[0].text).all_done, true);
  }
});

test('a set answered in one call says cancelled, not failed, for the stopped one', async () => {
  const call = setup();
  const out = await call('generate_image', { prompts: ['a lake', 'a hill'], model: 'z-image' });
  assert.deepEqual(out.structuredContent.generations.map((g) => g.state), ['cancelled', 'completed']);
  const card = mount({ call });
  await card.deliver(out);
  assert.match(card.chip(), /1 cancelled/);
  assert.ok(!/failed/i.test(card.chip()), card.chip());
});

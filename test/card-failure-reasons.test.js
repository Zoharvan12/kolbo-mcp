'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const WHY = 'The prompt was blocked: it names a real public figure.';
const mp4 = (id) => `https://media.kolbo.ai/${id}.mp4`;
// `runs`: id -> list of states, one per status read (the last one repeats).
function setup(runs) {
  let sent = 0;
  const ids = Object.keys(runs);
  const api = fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: ids[sent++], session_id: 's1' }),
    '/^GET /v1/generate/[^/]+/status$/': (path, body, nth) => {
      const id = path.split('/')[3];
      const state = runs[id][Math.min(nth, runs[id].length) - 1];
      return { success: true, generation_id: id, state, ...(state === 'failed' ? { error: WHY } : {}), ...(state === 'completed' ? { result: { urls: [mp4(id)], model: 'veo-3' } } : {}) };
    },
  });
  return tools(api);
}

test('a failed video says why, on the card, in the retry message and to the assistant', async () => {
  const call = setup({ v1: ['processing', 'failed'] });
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompt: 'a president dances', model: 'veo-3' }));
  await card.pass(20000);
  assert.equal(card.chip(), 'Failed');
  assert.ok(card.text('stage').includes(WHY), card.text('stage'));
  await card.click('retry-btn');
  assert.ok(card.messages[0].includes(WHY));
  assert.ok(card.contexts.some((c) => c.includes('v1') && c.includes(WHY)), 'the assistant was not told');
});

test('a failed clip in a set keeps its tile and its reason, while others run and at the end', async () => {
  const call = setup({ v1: ['failed'], v2: ['processing', 'completed'] });
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompts: ['a president dances', 'a quiet lake'], model: 'veo-3' }));
  await card.pass(1000);
  assert.equal(card.chip(), 'Generating');
  assert.match(card.cells['[data-cell="0"]'].innerHTML, /failed[\s\S]*real public figure/, 'the failed tile must not keep loading');
  await card.pass(20000);
  assert.equal(card.chip(), '1 failed');
  assert.ok(card.html('stage').includes(mp4('v2')));
  assert.ok(card.text('stage').includes(WHY) && card.text('stage').includes('a president dances'), card.text('stage'));
  assert.ok(card.contexts[0].includes(WHY) && card.contexts[0].includes(mp4('v2')));
});

test('a set where everything failed gives the reason', async () => {
  const call = setup({ v1: ['failed'], v2: ['failed'] });
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompts: ['one', 'two'], model: 'veo-3' }));
  await card.pass(1000);
  assert.ok(card.text('stage').includes('All 2 generations failed: ' + WHY), card.text('stage'));
  assert.ok(card.contexts.some((c) => c.includes(WHY)));
});

test('a status check of a failed generation shows the reason', async () => {
  const call = setup({ v1: ['failed'] });
  const card = mount({ call });
  const status = await call('get_generation_status', { generation_id: 'v1' });
  assert.equal(status.structuredContent.error, WHY);
  await card.deliver(status);
  assert.ok(card.text('stage').includes(WHY), card.text('stage'));
});

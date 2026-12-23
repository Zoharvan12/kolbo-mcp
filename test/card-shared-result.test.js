'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const mp4 = (id) => `https://media.kolbo.ai/${id}.mp4`;
// `state` is what the API holds and may change; `reads` counts the status reads per id.
function setup(state) {
  let sent = 0;
  const reads = {};
  const call = tools(fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: Object.keys(state)[sent++], session_id: 's1' }),
    '/^GET /v1/generate/[^/]+/status$/': (path) => {
      const id = path.split('/')[3];
      reads[id] = (reads[id] || 0) + 1;
      return { success: true, generation_id: id, state: state[id], ...(state[id] === 'completed' ? { result: { urls: [mp4(id)] } } : {}) };
    },
  }));
  return { call, reads };
}
const check = (call, ids) => call('get_generation_status', ids.length > 1 ? { generation_ids: ids } : { generation_id: ids[0] });
async function open(call, payload, storage) {
  const card = mount({ call, storage });
  await card.deliver(payload);
  await card.pass(1000);
  return card;
}
const looks = async (card) => { await card.click('btn-recreate'); return [card.text('chips'), card.text('stage'), card.messages[0]]; };

test('a card keeps its settings when a status check of the same job finished last', async () => {
  for (const args of [{ prompt: 'a lake' }, { prompts: ['a lake at dawn', 'a hill in rain'] }]) {
    const state = args.prompts ? { v1: 'processing', v2: 'processing' } : { v1: 'processing' };
    const { call } = setup(state);
    const storage = new Map();
    const submit = await call('generate_video', { ...args, model: 'veo-3', duration: 8, resolution: '1080p', aspect_ratio: '9:16' });
    const made = await open(call, submit, storage);
    const checked = await open(call, await check(call, Object.keys(state)), storage);
    for (const id of Object.keys(state)) state[id] = 'completed';
    await made.pass(20000);
    const live = await looks(made);
    assert.match(live[0], /8s[\s\S]*1080p[\s\S]*9:16/);
    assert.match(live[2], /Duration: 8 seconds/);
    await checked.pass(20000); // writes last
    assert.deepEqual(await looks(await open(call, submit, storage)), live);
  }
});

test('two sets that start with the same id do not show each other\'s results', async () => {
  const state = { a: 'processing', b: 'processing', c: 'processing' };
  const { call, reads } = setup(state);
  const storage = new Map();
  const first = await check(call, ['a', 'b']);
  const second = await check(call, ['a', 'c']);
  const one = await open(call, first, storage);
  state.a = state.b = 'completed';
  await one.pass(20000);
  assert.ok(one.html('stage').includes(mp4('b')));

  reads.c = 0;
  const two = await open(call, second, storage);
  assert.equal(two.chip(), 'Generating');
  assert.ok(reads.c > 0, 'the second set was never checked');
  assert.ok(!two.html('stage').includes(mp4('b')));
  state.c = 'completed';
  await two.pass(20000);
  assert.ok(two.html('stage').includes(mp4('a')) && two.html('stage').includes(mp4('c')));
});

test('Recreate on a reopened card still sends the enhanced prompt that was used', async () => {
  const call = tools(fakeApi({
    'POST /v1/generate/video': { success: true, generation_id: 'v1', session_id: 's1' },
    '/^GET /v1/generate/[^/]+/status$/': { success: true, generation_id: 'v1', state: 'completed', result: { urls: [mp4('v1')], prompt: 'a lake', prompt_used: 'A wide cinematic lake at dawn' } },
  }));
  const storage = new Map();
  const submit = await call('generate_video', { prompt: 'a lake', enhance_prompt: true, model: 'veo-3' });
  const live = await open(call, submit, storage);
  await live.pass(20000);
  await live.click('btn-recreate');
  assert.match(live.messages[0], /A wide cinematic lake at dawn/);
  const again = await open(call, submit, storage);
  await again.click('btn-recreate');
  assert.equal(again.messages[0], live.messages[0]);
});

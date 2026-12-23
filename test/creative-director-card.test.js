'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const ID = '6af000000000000000000001';
const img = (n) => `https://media.kolbo.ai/scene-${n}.png`;
const scene = (n, status) => ({
  scene_number: n, status, title: `Beat ${n}`,
  ...(status === 'completed' ? { image_urls: [img(n)] } : {}),
  ...(status === 'failed' ? { error: 'The prompt was blocked: a real public figure.' } : {}),
});
// The real API: no scenes at first (the plan is still being written), then running, then final.
const state = (s, statuses = []) => ({ success: true, generation_id: ID, state: s, scenes: statuses.map((st, i) => scene(i + 1, st)),
  ...(s === 'failed' ? { error: 'Creative Director generation failed' } : {}) });
const LIFE = [state('pending'), state('processing', ['processing', 'processing']), state('processing', ['completed', 'processing']), state('completed', ['completed', 'completed'])];
const args = { prompt: 'a launch campaign', scene_count: 2, model: 'nano-banana-2' };

function setup(life) {
  const api = fakeApi({
    'POST /v1/generate/creative-director': { success: true, generation_id: ID, session_id: 's1' },
    [`GET /v1/generate/creative-director/${ID}/status`]: (p, b, n) => life[Math.min(n, life.length) - 1],
  });
  return { api, call: tools(api) };
}

test('a Creative Director card stays live from an empty batch to the finished images', async () => {
  const { call } = setup(LIFE);
  const card = mount({ call });
  await card.input('generate_creative_director', args);
  await card.deliver(await call('generate_creative_director', args));

  await card.pass(1000); // first check: scenes []
  assert.equal(card.calls.length, 1);
  assert.equal(card.chip(), 'Generating');
  assert.match(card.text('chips'), /2 images/, 'an image batch must not be labelled as videos');
  assert.doesNotMatch(card.text('chips'), /video/);
  assert.match(card.text('actions'), /Stop/);

  await card.pass(13000); // running
  assert.equal(card.chip(), 'Generating');
  assert.equal(card.contexts.length, 0, 'the assistant was told a running batch is finished');

  await card.pass(20000);
  assert.equal(card.calls.length, 4, 'polling must run until the batch is final, then stop');
  assert.ok(card.html('stage').includes(img(1)) && card.html('stage').includes(img(2)));
  assert.equal(card.chip(), '');
  assert.match(card.text('chips'), /2 images/);
  assert.equal(card.contexts.length, 1);
  assert.ok(card.contexts[0].includes(img(1)) && card.contexts[0].includes(img(2)), 'the assistant did not get the image links');
  await card.pass(60000);
  assert.equal(card.calls.length, 4);
});

test('a video batch is labelled as videos', async () => {
  const { call } = setup(LIFE);
  const card = mount({ call });
  await card.deliver(await call('generate_creative_director', { ...args, workflow_type: 'video' }));
  await card.pass(1000);
  assert.match(card.text('chips'), /2 videos/);
});

test('a reopened chat paints the finished Creative Director card at once', async () => {
  const { call } = setup(LIFE);
  const submit = await call('generate_creative_director', args);
  const first = mount({ call });
  await first.deliver(submit);
  await first.pass(40000);
  const again = mount({ call, storage: first.storage });
  await again.deliver(submit);
  assert.ok(again.html('stage').includes(img(2)));
  await again.pass(30000);
  assert.equal(again.calls.length, 0);
});

test('a false "finished" entry left by an older card is ignored and replaced', async () => {
  for (const items of [[], [{ id: `${ID}-1`, state: 'completed', url: img(1) }, { id: `${ID}-2`, state: 'processing', title: 'Beat 2' }]]) {
    const storage = new Map([[`kolbo:done:${ID}`, JSON.stringify({ t: 1, d: { phase: 'completed', kind: 'status', tool: 'generate_creative_director', generation_id: ID, urls: [], items } })]]);
    const { call } = setup([LIFE[3]]);
    const card = mount({ call, storage });
    await card.deliver(await call('generate_creative_director', args));
    assert.equal(card.chip(), 'Generating');
    await card.pass(1000);
    assert.ok(card.html('stage').includes(img(2)));
    assert.equal(JSON.parse(storage.get(`kolbo:done:${ID}`)).d.items.length, 2, 'the bad entry must be overwritten');
  }
});

test('a failed Creative Director batch ends as Failed, not as finished', async () => {
  const { call } = setup([LIFE[1], state('failed', ['failed', 'failed'])]);
  const card = mount({ call });
  await card.deliver(await call('generate_creative_director', args));
  await card.pass(20000);
  assert.equal(card.calls.length, 2);
  assert.equal(card.chip(), 'Failed');
  assert.match(card.text('stage'), /Creative Director generation failed/);
  assert.deepEqual([...card.storage.keys()].filter((k) => k.startsWith('kolbo:done:')), [], 'a failure must not be stored as a finished result');
});

test('a status check of a running batch becomes a live card that finishes on its own', async () => {
  for (const start of [0, 2]) { // no scenes yet / one of two scenes done
    const { call } = setup(LIFE.slice(start));
    const card = mount({ call });
    await card.input('get_creative_director_status', { generation_id: ID });
    await card.deliver(await call('get_creative_director_status', { generation_id: ID }));
    assert.equal(card.chip(), 'Generating');
    await card.pass(40000);
    assert.ok(card.calls.length && card.calls.every((c) => c.name === 'get_creative_director_status' && c.args.generation_id === ID), JSON.stringify(card.calls));
    assert.ok(card.html('stage').includes(img(1)) && card.html('stage').includes(img(2)));
  }
});

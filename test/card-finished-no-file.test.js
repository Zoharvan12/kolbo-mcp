'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const png = 'https://media.kolbo.ai/a.png';
// `jobs`: id -> [result, states...]; one state per status read, the last one repeats.
function setup(jobs) {
  return tools(fakeApi({
    '/^GET /v1/generate/[^/]+/status$/': (path, body, nth) => {
      const id = path.split('/')[3];
      const [result, ...states] = jobs[id];
      const state = states[Math.min(nth, states.length) - 1];
      return { success: true, generation_id: id, state, ...(state === 'completed' ? { result } : {}), ...(state === 'failed' ? { error: 'Refused.' } : {}) };
    },
  }));
}
async function follow(jobs) {
  const call = setup(jobs);
  const args = { generation_ids: Object.keys(jobs) };
  const card = mount({ call });
  await card.input('get_generation_status', args);
  const first = await call('get_generation_status', args);
  await card.deliver(first);
  await card.pass(1000);
  return { card, first, call };
}
const TEXT = { text: 'Hello from the recording.' };
const IMAGE = { urls: [png], model: 'nano-banana-2' };

test('a transcript that finished beside a running image is Ready, not failed', async () => {
  const { card } = await follow({ t1: [TEXT, 'completed'], i1: [IMAGE, 'processing', 'processing', 'completed'] });
  assert.equal(card.chip(), 'Generating');
  assert.match(card.cells['[data-cell="0"]'].innerHTML, /Ready/, 'the finished tile must not keep loading');
  await card.pass(30000);
  assert.equal(card.chip(), '');
  assert.ok(card.html('stage').includes(png));
  assert.match(card.text('stage'), /Ready/);
  assert.doesNotMatch(card.html('stage'), /failed|class="[^"]*\bfail\b/);
  assert.equal(card.contexts.length, 1);
  assert.match(card.contexts[0], /2 of 2 succeeded/);
  assert.match(card.contexts[0], /without a media file[^\n]*: t1/);
  assert.doesNotMatch(card.contexts[0], /Failed/);
});

test('a set of transcripts that finishes live is not reported as failed', async () => {
  const jobs = { t1: [TEXT, 'processing', 'completed'], t2: [TEXT, 'processing', 'completed'] };
  const { card, first, call } = await follow(jobs);
  await card.pass(30000);
  assert.equal(card.chip(), '');
  assert.equal(card.text('stage').match(/Ready/g).length, 2, card.text('stage'));
  assert.equal(card.contexts.length, 1);
  assert.match(card.contexts[0], /2 of 2 succeeded/);

  const again = mount({ call, storage: card.storage });
  await again.deliver(first);
  await again.pass(30000);
  assert.equal(again.text('stage').match(/Ready/g).length, 2);
  assert.deepEqual(again.contexts, [], 'the assistant heard about it when it finished');
});

test('a real failure beside a transcript is still counted, alone', async () => {
  const { card } = await follow({ t1: [TEXT, 'completed'], i1: [IMAGE, 'processing', 'failed'] });
  await card.pass(30000);
  assert.equal(card.chip(), '1 failed');
  assert.match(card.text('stage'), /Ready[\s\S]*failed Refused\./);
  assert.match(card.contexts[0], /1 of 2 succeeded[\s\S]*Failed: 1 \(Refused\.\)/);
});

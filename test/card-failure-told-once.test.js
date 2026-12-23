'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

function setup(states) {
  let sent = 0;
  const reads = {};
  const ids = Object.keys(states);
  return tools(fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: ids[sent++], session_id: 's1' }),
    '/^GET /v1/generate/[^/]+/status$/': (path) => {
      const id = path.split('/')[3];
      const state = states[id][Math.min(reads[id] = (reads[id] || 0) + 1, states[id].length) - 1];
      return { success: true, generation_id: id, state, ...(state === 'failed' ? { error: 'Refused.' } : {}) };
    },
  }));
}
async function open(call, submit, storage) {
  const card = mount({ call, storage });
  await card.deliver(submit);
  await card.pass(20000);
  assert.match(card.text('stage'), /Refused\./, 'the card itself always says why');
  return card.contexts.length;
}
const blocked = () => Object.assign(new Map(), { get() { throw new Error('denied'); }, has() { throw new Error('denied'); }, set() { throw new Error('denied'); } });

test('the assistant hears about a failure once, not each time the chat is opened', async () => {
  for (const args of [{ prompt: 'a' }, { prompts: ['a', 'b'] }]) {
    // Refused before the first check, and refused while the card was following it.
    for (const states of [['failed'], ['processing', 'failed']]) {
      const call = setup(args.prompts ? { v1: states, v2: states } : { v1: states });
      const submit = await call('generate_video', { ...args, model: 'veo-3' });
      const storage = new Map();
      assert.equal(await open(call, submit, storage), 1);
      assert.equal(await open(call, submit, storage), 0);
      assert.equal(await open(call, submit, storage), 0);
    }
  }
});

test('where nothing can be stored, only a failure the card saw happen is told', async () => {
  const call = setup({ v1: ['processing', 'failed'] });
  const submit = await call('generate_video', { prompt: 'a', model: 'veo-3' });
  assert.equal(await open(call, submit, blocked()), 1);
  assert.equal(await open(call, submit, blocked()), 0);
});

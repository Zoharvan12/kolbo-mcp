'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

const one = { structuredContent: { widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video', generation_id: 'v1', prompt: 'a lake' } };
const set = { structuredContent: { ...one.structuredContent, generation_ids: ['v1', 'v2'], prompts: ['a lake', 'a hill'], count: 2 } };
// The server's answer to a status check, `running` times still working and then cancelled.
function open(payload, running) {
  let left = running;
  const card = mount({ call: async (name, args) => {
    const state = left-- > 0 ? 'processing' : 'cancelled';
    return { structuredContent: args.generation_ids ? { all_done: state === 'cancelled', items: args.generation_ids.map((id) => ({ id, state })) } : { state } };
  } });
  return card.deliver(payload).then(() => card.pass(30000)).then(() => card);
}

test('a job that was stopped still reads as cancelled when the chat is opened again', async () => {
  for (const payload of [one, set]) {
    const card = await open(payload, 0);
    assert.equal(card.chip(), 'Cancelled');
    assert.equal(card.text('stage'), 'Generation cancelled.');
    assert.deepEqual(card.contexts, [], 'the assistant heard about it when it happened');
    await card.click('retry-btn');
    assert.match(card.messages[0], /again — I cancelled the previous one/);
  }
});

test('a job cancelled elsewhere while its card is open is told to the assistant once', async () => {
  for (const [payload, ids] of [[one, 'v1'], [set, 'v1, v2']]) {
    const card = await open(payload, 1);
    assert.equal(card.chip(), 'Cancelled');
    assert.deepEqual(card.contexts, ['Generation ' + ids + ' was cancelled. Do not poll it or report it as in progress.']);
  }
});

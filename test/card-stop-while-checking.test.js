'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, flush } = require('./_card');

const WHY = 'Already rendering at the provider.';
const status = (ids) => ({ structuredContent: ids.length > 1 ? { all_done: false, items: ids.map((id) => ({ id, state: 'processing' })) } : { state: 'processing' } });
const refused = { structuredContent: { cancelled: false, reason: WHY } };
const noAnswer = () => Promise.reject(Object.assign(new Error('The host did not answer.'), { code: 'KOLBO_HOST_TIMEOUT' }));

/** Stop is pressed while the second status read is still open. `cancel(id)` answers the Stop, `answer()` ends the read. */
async function stopDuringRead(ids, cancel) {
  let reads = 0, answer;
  const card = mount({ call: (name, args) => {
    if (name === 'cancel_generation') return cancel(args.generation_id);
    return ++reads === 2 ? new Promise((done) => { answer = () => { done(status(ids)); return flush(); }; }) : status(ids);
  } });
  await card.deliver({ structuredContent: { widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video', generation_id: ids[0], prompt: 'a lake',
    ...(ids.length > 1 ? { generation_ids: ids, prompts: ids, count: ids.length } : {}) } });
  await card.pass(7000);
  assert.equal(reads, 2);
  await card.click('stop-btn'); // asks
  await card.click('stop-btn'); // confirms
  return { card, answer: () => answer(), reads: () => reads };
}

test('a Stop that was refused while a status read was open says why, and keeps saying it', async () => {
  for (const [ids, cancel, said] of [
    [['v1'], () => refused, 'Could not stop it: ' + WHY],
    [['v1', 'v2'], (id) => (id === 'v1' ? noAnswer() : refused), 'Could not stop it: ' + WHY],
    [['v1'], () => Promise.reject(new Error('host error')), 'Could not stop it. It may still be running.'],
  ]) {
    const { card, answer, reads } = await stopDuringRead(ids, cancel);
    assert.equal(card.chip(), 'Generating', 'the app did answer');
    assert.equal(card.text('actions'), 'Stop ' + said);
    await answer();
    assert.equal(card.chip(), 'Generating');
    assert.equal(card.text('actions'), 'Stop ' + said);
    await card.pass(12000);
    assert.ok(reads() > 2, 'the card must keep following the job');
  }
});

test('when the open read is never answered the card still says that no updates come', async () => {
  const { card, answer } = await stopDuringRead(['v1'], () => refused);
  await card.pass(31000);
  assert.equal(card.chip(), 'No updates here');
  await answer();
  assert.equal(card.chip(), 'Generating');
});

test('an app that did not answer the Stop either is called silent at once', async () => {
  for (const ids of [['v1'], ['v1', 'v2']]) {
    const { card } = await stopDuringRead(ids, noAnswer);
    assert.equal(card.chip(), 'No updates here');
  }
});

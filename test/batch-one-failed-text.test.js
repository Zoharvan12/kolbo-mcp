'use strict';
// A text host gets the whole batch in one answer. One blocked prompt must not hide the
// finished, paid pictures: the agent would run the batch again and charge the user twice.
const test = require('node:test');
const assert = require('node:assert/strict');
const { tools, fakeApi, httpError } = require('./_card');

const done = (n) => ({ state: 'completed', credits_used: 10, result: { model: 'm', urls: [`https://media.kolbo.ai/${n}.png`] } });
function batch(states, tool = 'generate_image', args = { prompts: ['a', 'b', 'c'] }) {
  let n = 0;
  const api = fakeApi({
    '/^POST \\/v1\\/generate\\/(image|image-edit|video|video\\/from-image)$/': () => ({ generation_id: `g${++n}`, session_id: 's' }),
    '/^GET \\/v1\\/generate\\/g\\d\\/status$/': (path) => states[path.split('/')[3]],
  });
  return tools(api, {})(tool, args);
}

for (const [tool, args] of [
  ['generate_image'], ['generate_video'],
  ['generate_image_edit', { prompts: ['a', 'b', 'c'], source_images: ['https://media.kolbo.ai/s.png'] }],
  ['generate_video_from_image', { items: ['a', 'b', 'c'].map((prompt) => ({ prompt, image_url: 'https://media.kolbo.ai/s.png' })) }],
]) {
  test(`${tool}: a blocked item is named next to the finished ones`, async () => {
    const out = await batch({ g1: done('one'), g2: { state: 'failed', error: 'Blocked by the safety filter' }, g3: done('three') }, tool, args);
    assert.notEqual(out.isError, true, out.content[0].text);
    const rows = JSON.parse(out.content[0].text).generations;
    assert.deepEqual(rows.map((r) => [r.generation_id, r.status, r.urls && r.urls[0]]), [
      ['g1', 'completed', 'https://media.kolbo.ai/one.png'], ['g2', 'failed', undefined], ['g3', 'completed', 'https://media.kolbo.ai/three.png'],
    ]);
    assert.equal(rows[1].error, 'Blocked by the safety filter');
    assert.deepEqual(out.structuredContent.items.map((it) => [it.state, it.error]), [['completed', undefined], ['failed', 'Blocked by the safety filter'], ['completed', undefined]]);
  });
}

test('an item whose status cannot be read keeps its id and does not hide the others', async () => {
  const out = await batch({ g1: done('one'), g2: httpError(404, 'Generation not found'), g3: { state: 'cancelled' } });
  const rows = JSON.parse(out.content[0].text).generations;
  assert.deepEqual(rows.map((r) => r.status), ['completed', 'processing', 'cancelled']);
  assert.match(rows[1].note, /Generation not found.*get_generation_status/);
});

test('a batch in which every item failed is still an error', async () => {
  const failed = { state: 'failed', error: 'Blocked by the safety filter' };
  const out = await batch({ g1: failed, g2: failed, g3: failed });
  assert.equal(out.isError, true);
  assert.match(out.content[0].text, /Blocked by the safety filter/);
});

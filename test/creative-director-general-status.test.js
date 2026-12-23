'use strict';
// The general status tool is accepted for a Creative Director id: the API answers with scenes[] and no `result`.
// Card hosts drop the text, so the scenes have to be in the card data, or a finished, paid set looks empty.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const SET = '6af000000000000000000001';
const img = (n) => `https://media.kolbo.ai/scene-${n}.png`;
const PHOTO = 'https://media.kolbo.ai/photo.png';
const scene = (n, status) => ({ scene_number: n, status, title: `Beat ${n}`, ...(status === 'completed' ? { image_urls: [img(n)] } : {}) });
const set = (state, ...statuses) => ({ success: true, generation_id: SET, type: 'creative_director', state, scenes: statuses.map((s, i) => scene(i + 1, s)) });
const photo = (state) => ({ success: true, generation_id: 'photo', type: 'image', state, ...(state === 'completed' ? { result: { urls: [PHOTO], model: 'm' } } : {}) });
const DONE = set('completed', 'completed', 'completed');

// `life` = the set's answers in turn; the photo finishes together with the set's last one.
function setup(...life) {
  let asked = 0;
  return tools(fakeApi({
    [`/^GET /v1/generate/(creative-director/)?${SET}/status$/`]: () => life[Math.min(++asked, life.length) - 1],
    'GET /v1/generate/photo/status': (p, b, nth) => photo(nth < life.length ? 'processing' : 'completed'),
  }));
}
const shown = (card) => [img(1), img(2), PHOTO].filter((url) => card.html('stage').includes(`src="${url}"`));
const open = async (call, args) => {
  const card = mount({ call });
  await card.input('get_generation_status', args);
  await card.deliver(await call('get_generation_status', args));
  return card;
};

test('a finished set checked with the general tool shows and reports every picture', async () => {
  for (const args of [{ generation_id: SET }, { generation_id: SET, wait: true }]) {
    const { structuredContent, content } = await setup(DONE)('get_generation_status', args);
    assert.deepEqual(structuredContent.scenes.map((s) => s.image_urls[0]), [img(1), img(2)]);
    assert.match(structuredContent._hint, /FINAL state/);
    assert.equal(JSON.parse(content[0].text).type, 'creative_director', 'the text answer stays what it was');
    assert.deepEqual(shown(await open(setup(DONE), args)), [img(1), img(2)]);
  }
});

test('a finished set in a list keeps all its pictures next to the others', async () => {
  const args = { generation_ids: [SET, 'photo'] };
  const { structuredContent: s } = await setup(DONE)('get_generation_status', args);
  assert.deepEqual(s.items.find((it) => it.id === SET).scenes.map((x) => x.image_urls[0]), [img(1), img(2)]);
  assert.equal(s.completed, 2, 'counted by generation, not by picture');
  assert.deepEqual(shown(await open(setup(DONE), args)), [img(1), img(2), PHOTO]);
});

test('a running set followed from the general tool ends on its pictures, and only real ids are checked', async () => {
  const life = [set('processing', 'processing', 'processing'), set('processing', 'completed', 'processing'), DONE];
  for (const [args, pictures] of [[{ generation_id: SET }, [img(1), img(2)]], [{ generation_ids: [SET, 'photo'] }, [img(1), img(2), PHOTO]]]) {
    const card = await open(setup(...life), args);
    assert.equal(card.chip(), 'Generating');
    await card.pass(60000);
    assert.deepEqual(shown(card), pictures);
    for (const { args: a } of card.calls) for (const id of a.generation_ids || [a.generation_id]) assert.ok([SET, 'photo'].includes(id), id);
    assert.equal(card.contexts.length, 1);
    for (const url of pictures) assert.equal(card.contexts[0].split(url).length, 2, `${url} told once: ${card.contexts[0]}`);
  }
});

test('waiting on a set that was stopped or outlasts the wait still brings what is finished', async (t) => {
  process.env.KOLBO_MCP_WAIT_MS = '20';
  t.after(() => { delete process.env.KOLBO_MCP_WAIT_MS; });
  for (const state of ['cancelled', 'processing']) {
    const { structuredContent, content } = await setup(set(state, 'completed', state))('get_generation_status', { generation_id: SET, wait: true });
    assert.equal(structuredContent.state, state);
    assert.deepEqual(structuredContent.scenes[0].image_urls, [img(1)]);
    assert.deepEqual(JSON.parse(content[0].text).scenes[0].image_urls, [img(1)]);
  }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');

const ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const url = (n, ext = 'png') => `https://media.kolbo.ai/${n}.${ext}`;

test('a polled result keeps the image count and the moodboard name on the card', async () => {
  const call = tools(fakeApi({
    'GET /v1/moodboards': { moodboards: [{ id: ID, name: 'Noir Nights' }] },
    'GET /v1/generate/i1/status': { success: true, state: 'completed', result: { urls: [1, 2, 3, 4].map((n) => url(n)), model: 'nano-banana-2', moodboard: { id: ID, name: 'Noir Nights' } } },
  }));
  const card = mount({ call });
  await card.deliver({ content: [], structuredContent: {
    widget: 'generation', phase: 'generating', tool: 'generate_image', kind: 'image', generation_id: 'i1', count: 4, prompt: 'a street',
    model: 'nano-banana-2', settings: { moodboard_id: ID }, moodboards: [{ id: ID, name: 'Noir Nights' }], status_args: { generation_id: 'i1', wait: true },
  } });
  assert.match(card.text('chips'), /4 images/);
  await card.pass(3000);
  assert.ok(card.html('stage').includes(url(4)));
  assert.match(card.text('chips'), /4 images/);
  assert.match(card.text('chips'), /Noir Nights/);
  assert.ok(!card.html('chips').includes(ID), card.html('chips'));
});

test('the status answer counts what came back and leaves out an empty moodboard list', async () => {
  const status = (urls) => ({ success: true, state: 'completed', result: { urls } });
  const call = tools(fakeApi({
    'GET /v1/generate/a/status': status([url(1), url(2)]), 'GET /v1/generate/b/status': status([url(1)]),
    'GET /v1/generate/c/status': status([url('m', 'glb'), url('m', 'usdz')]), 'GET /v1/generate/d/status': { success: true, state: 'processing' },
  }));
  const card = async (id) => (await call('get_generation_status', { generation_id: id })).structuredContent;
  assert.equal((await card('a')).count, 2);
  assert.equal((await card('b')).count, 1);
  assert.equal((await card('c')).count, 1, 'formats of one 3D model are not several models');
  assert.equal((await card('d')).count, 1);
  assert.ok(!('moodboards' in (await card('a'))));
});

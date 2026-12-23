'use strict';
// An item of a set without a prompt is not sent. It has to be named like any other item that was not accepted.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi } = require('./_card');
const { realServer, json } = require('./support/real-server');

const skipped = (n) => ({ prompt: `(item ${n}: no prompt)`, error: 'Empty prompt, not submitted.' });
const accept = (_body, nth) => ({ success: true, generation_id: `g${nth}`, session_id: 's1' });
const stills = ['a boat', '  ', 'a hill'].map((prompt, i) => ({ image_url: `https://x.test/${i + 1}.png`, prompt }));

test('a still without a prompt is reported, not dropped', async (t) => {
  const { call, calls } = realServer(t, { 'POST /v1/generate/video/from-image': accept }, { apps: true });
  const result = await call('generate_video_from_image', { items: stills, model: 'm' });
  assert.equal(calls.filter((c) => c.method === 'POST').length, 2);
  assert.deepEqual(json(result).failed_submissions, [skipped(2)]);
  assert.deepEqual(result.structuredContent.failed_submissions, [skipped(2)]);
});

test('the card says which one is missing', async () => {
  const call = tools(fakeApi({ 'POST /v1/generate/image': (p, b, nth) => accept(b, nth), '/^GET /v1/generate/g[0-9]/status$/': { success: true, state: 'completed', result: { urls: ['https://media.kolbo.ai/a.png'] } } }));
  const card = mount({ call });
  await card.deliver(await call('generate_image', { prompts: ['a lake', '', 'a hill'], model: 'm' }));
  assert.equal(card.text('refused'), 'Not accepted: “(item 2: no prompt)”. Empty prompt, not submitted.');
});

test('blank ones are not counted among the refused', async (t) => {
  const refused = { status: 400, body: { success: false, error: 'Prompt is not allowed.', code: 'BAD_PROMPT' } };
  const { call } = realServer(t, { 'POST /v1/generate/image': refused });
  await assert.rejects(call('generate_image', { prompts: ['', 'a', 'b'], model: 'm' }), /All 2 batch submissions failed: Prompt is not allowed\./);
});

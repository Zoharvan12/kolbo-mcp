'use strict';
// A set of which some failed. The finished ones are paid for: unsaid, the assistant orders the whole set again.
const test = require('node:test');
const assert = require('node:assert/strict');
const { tools, fakeApi, httpError } = require('./_card');

const WHY = 'The model rejected this prompt.';
function setup(options) {
  const made = [];
  return tools(fakeApi({
    'POST /v1/generate/image': (p, body) => {
      if (/refuse/.test(body.prompt)) throw httpError(400, 'Prompt refused');
      made.push(body.prompt);
      return { success: true, generation_id: 'g' + made.length, session_id: 's1' };
    },
    '/^GET /v1/generate/g[0-9]/status$/': (p) => {
      const id = p.split('/')[3];
      return /fail/.test(made[id.slice(1) - 1]) ? { success: true, state: 'failed', error: WHY }
        : { success: true, state: 'completed', result: { urls: [`https://media.kolbo.ai/${id}.png`] } };
    },
  }), options);
}
const NOTE = (n, all) => new RegExp(`${n} of ${all} failed\\. The others are kept and paid: never submit those again\\. Only a failed one may be sent again\\.$`);

for (const [host, options] of [['a text app', {}], ['an app with cards', { apps: true }]]) {
  test(`${host}: a partly failed set says which part is paid, in the text and in the card data`, async () => {
    for (const [prompts, n] of [[['a', 'fail', 'c', 'd'], 1], [['a', 'fail', 'refuse'], 2], [['a', 'refuse'], 1]]) {
      const out = await setup(options)('generate_image', { prompts, model: 'z-image' });
      assert.match(out.structuredContent._hint, NOTE(n, prompts.length), prompts.join());
      assert.match(JSON.parse(out.content[0].text)._hint, NOTE(n, prompts.length), prompts.join());
    }
  });

  test(`${host}: a set that worked says nothing of the kind`, async () => {
    const out = await setup(options)('generate_image', { prompts: ['a', 'b'], model: 'z-image' });
    assert.doesNotMatch(JSON.stringify(out), /never submit those again/);
  });
}

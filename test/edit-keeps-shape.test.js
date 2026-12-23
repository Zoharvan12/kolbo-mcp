'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeApi } = require('./_card');
const { registerGenerateTools } = require('../src/tools/generate');

test('the assistant is told how an edit keeps the shape of the photo, and "auto" reaches the API', async () => {
  const client = fakeApi({
    'POST /v1/generate/image-edit': { generation_id: 'e1', session_id: 's' },
    'GET /v1/models': { models: [{ identifier: 'm', name: 'M', type: 'image_editing', supported_aspect_ratios: ['1:1', '16:9'] }] },
  });
  let schema, run;
  registerGenerateTools({ tool(name, _text, shape, handler) { if (name === 'generate_image_edit') { schema = shape; run = handler; } } }, client, { asyncGenerations: true });
  assert.match(schema.aspect_ratio.description, /Pass "auto"[^.]*shape of the source image/);
  assert.match(schema.aspect_ratio.description, /square/);
  const args = { prompt: 'make the sky sunset', source_images: ['https://media.kolbo.ai/wide.png'], model: 'm' };
  const sent = async (extra) => { await run({ ...args, ...extra }); return client.calls.filter((c) => c.key.startsWith('POST')).at(-1).body.aspect_ratio; };
  assert.equal(await sent({ aspect_ratio: 'auto' }), 'auto');
  assert.equal(await sent({ aspect_ratio: '1:1' }), '1:1');
  assert.equal(await sent({}), undefined, 'the default is unchanged');
});

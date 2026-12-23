'use strict';
// Stock presenters in generate_lipsync come out 16:9 only: the API refuses every other
// shape with a sentence that never names the shape (kolbo-api services/heygenAvatar6.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { fakeApi, tools, wire } = require('./_card');
const { registerGenerateTools } = require('../src/tools/generate');

const api = () => fakeApi({
  'POST /v1/generate/lipsync': (path, body) => (body.aspect_ratio && body.aspect_ratio !== '16:9' ? new Error('Check the avatar inputs, resolution and motion prompt.') : { generation_id: 'l1', session_id: 's' }),
  'GET /v1/generate/l1/status': { state: 'completed', type: 'lipsync', result: { urls: ['https://media.kolbo.ai/l.mp4'], model: 'm' } },
  'GET /v1/models': { models: [] }, // these models are hidden from the list
});
const args = (extra) => ({ stock_avatar: 'Abigail Sofa Front', audio: 'https://media.kolbo.ai/v.mp3', model: 'heygen/avatar-6/identity-to-video', ...extra });

for (const [host, options] of [['card host', { apps: true }], ['text host', {}]]) {
  test(`${host}: a vertical stock presenter is made in 16:9 and the answer says so`, async () => {
    const client = api();
    const out = await tools(client, options)('generate_lipsync', args({ aspect_ratio: '9:16' }));
    assert.notEqual(out.isError, true, out.content[0].text);
    assert.equal(client.calls.find((c) => c.key === 'POST /v1/generate/lipsync').body.aspect_ratio, '16:9');
    for (const seen of [out.content[0].text, JSON.stringify(out.structuredContent)]) {
      assert.match(seen, /9:16/);
      assert.match(seen, /16:9/);
      assert.match(seen, /create_avatar_video/);
    }
  });

  test(`${host}: 16:9 or no shape needs no remark`, async () => {
    for (const aspect_ratio of ['16:9', undefined]) {
      const out = await tools(api(), options)('generate_lipsync', args({ aspect_ratio }));
      assert.doesNotMatch(JSON.stringify(out), /create_avatar_video/);
    }
  });
}

test('the shapes a caller may send stay the same, and the text offers only 16:9', () => {
  let shape;
  registerGenerateTools({ tool(name, _text, schema) { if (name === 'generate_lipsync') shape = schema.aspect_ratio; } }, api(), {});
  for (const ratio of ['16:9', '9:16', '1:1', '4:5', '5:4']) assert.equal(z.object({ r: shape }).safeParse({ r: ratio }).success, true);
  assert.match(wire(shape.description), /16:9 is the only shape/);
});

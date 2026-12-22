'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeApi } = require('./_card');
const { registerGenerateTools } = require('../src/tools/generate');

test('a set of video scenes can be asked for with sound', async () => {
  const client = fakeApi({ 'POST /v1/generate/creative-director': { generation_id: 'cd1', session_id: 's' }, 'GET /v1/models': { models: [] } });
  let schema, run;
  registerGenerateTools({ tool(name, _text, shape, handler) { if (name === 'generate_creative_director') { schema = shape; run = handler; } } }, client, { apps: true });
  const sent = async (args) => {
    await run({ prompt: 'x', workflow_type: 'video', model: 'm', ...args });
    return client.calls.filter((c) => c.key.startsWith('POST')).at(-1).body;
  };
  assert.ok(schema.sound_enabled, 'the assistant has no way to ask for sound');
  assert.equal(schema.sound_enabled.isOptional(), true);
  assert.equal((await sent({ sound_enabled: true })).sound_enabled, true);
  assert.equal((await sent({ sound_enabled: false })).sound_enabled, false);
  assert.equal((await sent({})).sound_enabled, undefined, 'the default stays with the API');
});

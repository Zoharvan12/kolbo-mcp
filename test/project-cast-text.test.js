'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerProjectTools } = require('../src/tools/projects');

function setup() {
  const tools = {};
  const calls = [];
  const send = (method) => async (url, body) => {
    calls.push([method, url, body]);
    return { asset: { id: 'd1' }, note: body?.note, visual_dna: { id: 'd1' } };
  };
  registerProjectTools({ tool(name, description, schema, handler) { tools[name] = { description, schema, handler }; } }, {
    get: send('GET'), post: send('POST'), put: send('PUT'), delete: send('DELETE'),
  });
  return { tools, calls };
}

// `description` replaces the Visual DNA's own identity text, in every project that uses it.
test('linking a DNA asks for a purpose note, never for a new description', async () => {
  const { tools, calls } = setup();
  const link = tools.link_project_asset;
  const reply = await link.handler({ project_id: 'p1', asset_type: 'visual_dna', asset_id: 'd1', note: 'hero' });
  const { note, _hint } = JSON.parse(reply.content[0].text);

  assert.equal(note, 'hero');
  assert.deepEqual(calls.map(([method, url]) => `${method} ${url}`), [
    'POST /v1/projects/p1/assets/link',
    'PUT /v1/projects/p1/assets/visual_dna/d1/note',
  ]);
  for (const text of [link.description, _hint]) {
    assert.doesNotMatch(text, /write its (identity )?description/i);
    assert.match(text, /purpose/);
    assert.match(text, /`?description`? only when the user asks to change the DNA itself/);
  }
  assert.match(tools.update_project_asset.schema.description.description, /only when the user asks to change the DNA itself/);
});

test('update_project_asset still changes the DNA when a description is sent', async () => {
  const { tools, calls } = setup();
  await tools.update_project_asset.handler({ project_id: 'p1', asset_type: 'visual_dna', asset_id: 'd1', description: 'older now' });
  assert.deepEqual(calls, [['PUT', '/v1/visual-dna/d1', { prompt_helper: 'older now' }]]);
});

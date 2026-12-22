const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { registerGenerateTools } = require('../src/tools/generate.js');
const { registerVisualDnaTools } = require('../src/tools/visual_dna.js');
const { registerVoiceTools } = require('../src/tools/voices.js');

/** The tools behind the real MCP argument check; `calls` holds every write the API would get. */
async function setup(t) {
  const calls = [];
  const send = (method) => async (path, body) => {
    calls.push({ method, path, ...(body ? { body } : {}) });
    return { success: true, character_sheet_url: 'https://media.kolbo.ai/sheet.png' };
  };
  const api = { get: async () => ({ models: [] }), post: send('POST'), put: send('PUT'), delete: send('DELETE') };
  const server = new McpServer({ name: 'test', version: '1' });
  for (const register of [registerGenerateTools, registerVisualDnaTools, registerVoiceTools]) register(server, api);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await server.connect(a);
  await client.connect(b);
  t.after(() => client.close());
  return { calls, client, call: (name, args) => client.callTool({ name, arguments: args }) };
}

test('Creative Director takes a whole number of scenes from 1 to 8', async (t) => {
  const { calls, client, call } = await setup(t);
  const { tools } = await client.listTools();
  const { scene_count: schema } = tools.find((tool) => tool.name === 'generate_creative_director').inputSchema.properties;
  assert.deepEqual([schema.type, schema.minimum, schema.maximum], ['integer', 1, 8]);
  for (const scene_count of [13, 0, 2.5]) {
    const result = await call('generate_creative_director', { prompt: 'Amazon set', scene_count });
    assert.equal(result.isError, true, `scene_count ${scene_count} was accepted`);
    assert.match(result.content[0].text, /scene_count/);
  }
  assert.deepEqual(calls, []);
});

test('generate_character_sheet sends project_id only when given', async (t) => {
  const { calls, call } = await setup(t);
  const image_urls = ['https://media.kolbo.ai/a.png'];
  await call('generate_character_sheet', { image_urls, project_id: 'p1' });
  await call('generate_character_sheet', { image_urls });
  assert.deepEqual(calls.map((c) => c.body), [{ image_urls, project_id: 'p1' }, { image_urls }]);
});

test('delete_voice takes the custom_<id> that list_voices returns, or the bare id', async (t) => {
  const { calls, call } = await setup(t);
  const id = '65f000000000000000000001';
  await call('delete_voice', { voice_id: `custom_${id}` });
  await call('delete_voice', { voice_id: id });
  assert.deepEqual(calls.map((c) => c.path), [`/v1/voices/${id}`, `/v1/voices/${id}`]);
});

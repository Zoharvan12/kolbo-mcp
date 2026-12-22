const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerAgentTools } = require('../src/tools/agents.js');

const BODY = 'Line one with "quotes"\n\n## Steps\n1. Do it';
const SKILL = { id: 's1', name: 'Seller', description: 'Use for product pages', emoji: null, is_global: false };

/** The tools on a stand-in server; `calls` holds every request the API would get. */
function setup(answers = {}) {
  const tools = {};
  const calls = [];
  const send = (method) => async (path, body) => {
    calls.push({ method, path, ...(body ? { body } : {}) });
    return answers[method] || { success: true, agent: SKILL };
  };
  registerAgentTools(
    { tool: (name, description, schema, handler) => { tools[name] = { description, schema: z.object(schema), handler }; } },
    { get: send('GET'), post: send('POST'), put: send('PUT'), delete: send('DELETE') }
  );
  const call = async (name, args) => tools[name].handler(tools[name].schema.parse(args));
  return { tools, calls, call };
}

for (const [noun, idArg] of [['skill', 'skill_id'], ['agent', 'agent_id']]) {
  test(`list_${noun}s with ${idArg} returns that one ${noun} with its full text`, async () => {
    const { calls, call } = setup({ GET: { success: true, agent: { ...SKILL, instructions: BODY } } });
    const result = await call(`list_${noun}s`, { [idArg]: 's1', search: 'ignored' });
    assert.deepEqual(calls, [{ method: 'GET', path: '/v1/skills/s1' }]);
    assert.ok(result.content[0].text.endsWith(`Full instructions:\n${BODY}`));
    assert.match(result.content[0].text, /"description": "Use for product pages"/);
    assert.deepEqual(result.structuredContent.items.map((i) => i.title), ['Seller']);
    // Hosts that show the card give the model this payload and drop the text block.
    assert.equal(result.structuredContent.instructions, BODY);
  });

  test(`create_${noun} and update_${noun} send instructions`, async () => {
    const { calls, call } = setup();
    await call(`create_${noun}`, { description: 'When to use', instructions: BODY });
    await call(`update_${noun}`, { [idArg]: 's1', instructions: BODY });
    await call(`update_${noun}`, { [idArg]: 's1', description: 'New line' });
    // '' is an argument the model filled in without need, never a request to wipe the text.
    await call(`create_${noun}`, { description: 'Persona', instructions: '' });
    await call(`update_${noun}`, { [idArg]: 's1', name: 'Renamed', instructions: '' });
    assert.deepEqual(calls.map((c) => c.body), [
      { description: 'When to use', instructions: BODY },
      { instructions: BODY },
      { description: 'New line' },
      { description: 'Persona' },
      { name: 'Renamed' },
    ]);
  });
}

test('without an id the list is unchanged', async () => {
  const { calls, call } = setup({ GET: { success: true, agents: [SKILL], count: 1 } });
  const result = await call('list_skills', { search: 'sell', page: 2, skill_id: '' });
  assert.deepEqual(calls, [{ method: 'GET', path: '/v1/skills?search=sell&page=2' }]);
  assert.deepEqual(JSON.parse(result.content[0].text), { agents: [SKILL], count: 1 });
});

test('a persona without separate instructions reads as its description', async () => {
  const { call } = setup({ GET: { success: true, agent: { ...SKILL, instructions: null } } });
  const result = await call('list_skills', { skill_id: 's1' });
  assert.ok(result.content[0].text.endsWith('Full instructions:\nUse for product pages'));
  assert.equal(result.structuredContent.instructions, 'Use for product pages');
});

test('update passes on what the API says about the text it left alone', async () => {
  const { call } = setup({ PUT: { success: true, agent: SKILL, note: 'The full instructions were not changed.' } });
  const result = JSON.parse((await call('update_skill', { skill_id: 's1', description: 'B' })).content[0].text);
  assert.deepEqual(result, { agent: SKILL, note: 'The full instructions were not changed.' });
});

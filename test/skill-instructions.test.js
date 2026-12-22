'use strict';
// A skill can have long instructions next to a short description. An edit of the description
// alone replaces them, so the tools must be able to send both and must say what happens.
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerAgentTools } = require('../src/tools/agents');

const tools = {};
const sent = [];
registerAgentTools({ tool: (name, text, schema, handler) => { tools[name] = { text, schema, handler }; } }, {
  put: async (url, body) => { sent.push([url, body]); return { agent: { id: 'sk1', name: 'Deck writer' } }; },
});

for (const [name, idArg] of [['update_skill', 'skill_id'], ['update_agent', 'agent_id']]) {
  test(`${name} sends the instructions as they are, next to the description`, async () => {
    const args = z.object(tools[name].schema).parse({ [idArg]: 'sk1', description: 'Writes sales decks', instructions: ' RULE 1\n\n  RULE 2 ' });
    await tools[name].handler(args);
    assert.deepEqual(sent.pop(), ['/v1/skills/sk1', { description: 'Writes sales decks', instructions: ' RULE 1\n\n  RULE 2 ' }]);
    await tools[name].handler(z.object(tools[name].schema).parse({ [idArg]: 'sk1', description: 'Short' }));
    assert.deepEqual(sent.pop(), ['/v1/skills/sk1', { description: 'Short' }], 'a call from an older chat stays the same');
  });

  test(`${name} warns that a description alone can replace the instructions`, () => {
    const { text, schema } = tools[name];
    assert.match(text, /only `description`.*replace.*pass both/);
    assert.match(schema.description.description, /`instructions`/);
    assert.match(schema.instructions.description, /not shown by list_(skills|agents)/);
  });
}

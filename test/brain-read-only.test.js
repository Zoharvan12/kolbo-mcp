'use strict';
// Project brain: rules nobody can edit or delete must say so, or the agent offers to remove them and gets a 404.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerBrainTools } = require('../src/tools/brain');

// ---- F138
test('get_project_brain marks the rules that cannot be changed, and only those', async () => {
  const tools = {};
  const answer = { status: true, success: true, data: {
    projectId: 'p1', projectName: 'Acme', canEdit: true,
    rules: [
      { id: 'r1', content: 'Logo bottom right', layer: 'look', pinned: true, editable: true },
      { id: 'n1', content: 'Prefers night scenes', learned: true, editable: false },
    ],
    globalRules: [{ id: 'g1', content: 'Answer in Hebrew' }],
    brandRules: [{ id: 'b1', content: 'Never crop the logo', editable: false }],
  } };
  registerBrainTools({ tool(name, description, schema, handler) { tools[name] = { description, schema, handler }; } }, { get: async () => answer });
  const brain = JSON.parse((await tools.get_project_brain.handler({ project_id: 'p1' })).content[0].text);
  assert.deepEqual(brain.rules, [
    { id: 'r1', rule: 'Logo bottom right', layer: 'look', pinned: true },
    { id: 'n1', rule: 'Prefers night scenes', layer: null, pinned: false, learned: true, read_only: true },
  ]);
  assert.deepEqual(brain.about_you_rules, [{ id: 'g1', rule: 'Answer in Hebrew', layer: null, pinned: false }]);
  assert.equal(brain.brand_rules[0].read_only, true);
  for (const name of ['get_project_brain', 'update_brain_rule', 'delete_brain_rule']) assert.match(tools[name].description, /read_only/, name);
  assert.match(tools.delete_brain_rule.description, /add_brain_rule/);
});

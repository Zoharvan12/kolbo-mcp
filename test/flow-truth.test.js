'use strict';
// Flow tools: a run that needs attention must not be polled for ever, and every field the API takes gets through.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerFlowTools } = require('../src/tools/flow');

const tools = {};
registerFlowTools({ tool(name, description, schema, handler) { tools[name] = { description, schema, handler }; } }, {});

// ---- F135
test('get_flow_run names the final states and what to do with needs_attention', () => {
  const d = tools.get_flow_run.description;
  assert.match(d, /Final statuses: completed, failed, cancelled, needs_attention/);
  assert.match(d, /stop polling/i);
  assert.match(d, /tell the user/i);
  assert.match(tools.cancel_flow_run.description, /needs_attention/);
});

test('move and trash say that a needs_attention run blocks them and what works instead', () => {
  for (const name of ['move_flow_session', 'trash_flow_session']) assert.match(tools[name].description, /needs_attention/, name);
  assert.match(tools.move_flow_session.description, /duplicate_flow_session/);
});

'use strict';
// F164: every connection receives the whole tool list, and hosts that load it up front pay for it in context.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src');
const { registerFlowTools } = require('../src/tools/flow');
const contract = require('../src/tools/flow-contract.json');

const size = (value) => Buffer.byteLength(JSON.stringify(value));

async function list(t) {
  // Port 1 refuses: nothing here may reach a real API.
  const server = createServer({ apiKey: 'kolbo_test_size', apiBase: 'http://127.0.0.1:1/api', apps: true });
  const client = new Client({ name: 'size-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  t.after(async () => { await client.close(); await server.close(); });
  return (await client.listTools()).tools;
}

test('the tool list and the Flow edit tools stay within their size', async (t) => {
  const tools = await list(t);
  const bytes = (name) => size(tools.find((tool) => tool.name === name));
  assert.ok(bytes('update_flow_session') < 11000, `update_flow_session is ${bytes('update_flow_session')} bytes`);
  assert.ok(bytes('create_flow_session') < 6000, `create_flow_session is ${bytes('create_flow_session')} bytes`);
  assert.ok(size(tools) < 720000, `tools/list is ${size(tools)} bytes`);
});

test('the shorter Flow schema still names every operation, node type and field, with its type', async (t) => {
  const tools = await list(t);
  const { operations } = tools.find((tool) => tool.name === 'update_flow_session').inputSchema.properties;
  const { flow_data: flowData } = tools.find((tool) => tool.name === 'create_flow_session').inputSchema.properties;
  assert.deepEqual(operations.items.oneOf.map((op) => op.properties.op.const), [
    'node.add', 'node.update', 'node.remove', 'nodes.duplicate', 'edge.add', 'edge.update', 'edge.remove', 'input.reorder',
    'group.create', 'group.update', 'group.set_members', 'group.remove', 'layout.apply', 'session.update', 'output.select']);
  const edgeAdd = operations.items.oneOf.find((op) => op.properties.op.const === 'edge.add');
  assert.deepEqual(edgeAdd.required, ['op', 'source', 'target', 'source_handle', 'target_handle']);
  assert.deepEqual(operations.items.oneOf[0].properties.type.enum, contract.node_types);
  for (const schema of [operations, flowData]) {
    const { description } = schema, shown = JSON.stringify(schema);
    for (const field of [...contract.node_fields, ...contract.config_fields, ...contract.settings_fields]) {
      assert.match(shown, new RegExp(`\\b${field}\\b`), field);
    }
    // Types and the two notes that lived on single fields.
    assert.match(description, /\[true\/false\][^[]*\bsoundEnabled\b/);
    assert.match(description, /\[whole number from 1 to 100\][^[]*\bquantity\b/);
    assert.match(description, /"mix" plays the tracks together/);
    assert.match(description, /Measured by the editor/);
  }
});

test('a wrong Flow edit is refused before the API, and the answer says which field of which operation', async () => {
  const sent = [], tools = {};
  const save = async (url, body) => { sent.push(body); return { status: true, data: {} }; };
  registerFlowTools({ tool(name, description, schema, handler) { tools[name] = handler; } }, { patch: save, post: save });
  const update = (operation) => tools.update_flow_session({
    flow_session_id: 'f', expected_revision: '1', idempotency_key: 'k-12345678', operations: [{ op: 'node.remove', node_id: 'old' }, operation],
  });
  for (const [operation, expected] of [
    [{ op: 'node.update', node_id: 'n', fields: { config: { arbitrary: true } } }, /operations\[1\]\.fields\.config: .*"arbitrary"/],
    [{ op: 'node.update', node_id: 'n', fields: { config: { soundEnabled: 'yes' } } }, /operations\[1\]\.fields\.config\.soundEnabled: .*boolean/],
    [{ op: 'node.add', type: 'assistant', fields: { user_id: 'other' } }, /operations\[1\]\.fields: .*"user_id"/],
    [{ op: 'group.update', node_id: 'g', unset: ['label'] }, /operations\[1\]\.unset\[0\]/],
    [{ op: 'node.remove', node_id: '../a' }, /operations\[1\]\.node_id/],
  ]) await assert.rejects(update(operation), (err) => expected.test(err.message) && /Nothing was sent/.test(err.message), JSON.stringify(operation));
  await assert.rejects(tools.create_flow_session({
    project_id: 'p', idempotency_key: 'k-12345678', flow_data: { nodes: [{ id: 'a', type: 'assistant', position: { x: 0, y: 0 }, data: { status: 'completed' } }], edges: [] },
  }), /flow_data\.nodes\[0\]\.data: .*"status"/);
  assert.equal(sent.length, 0);
});

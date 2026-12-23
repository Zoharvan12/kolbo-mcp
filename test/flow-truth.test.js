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

// ---- F143: fields the API accepts were refused here
const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const { operation, initialGraph } = require('../src/tools/flow-schema');
const contract = require('../src/tools/flow-contract.json');

test('merge settings, extend resolution and measured media fields reach the API', async () => {
  const sent = [];
  const live = {};
  registerFlowTools({ tool(name, description, schema, handler) { live[name] = { schema, handler }; } }, { patch: async (url, body) => { sent.push(body); return { status: true, data: {} }; } });
  const operations = [
    { op: 'node.update', node_id: 'm', fields: { settings: { audioMode: 'sequence', minClips: 2 } } },
    { op: 'node.update', node_id: 'v', fields: { config: { extendResolution: '1080p' } } },
    { op: 'node.update', node_id: 'i', fields: { imageAspectRatio: 1.78, videoAspectRatio: 0.5625, videoDuration: 8.04, videoDimensions: { w: 1080, h: 1920 } } },
  ];
  const { update_flow_session: update } = live;
  await update.handler(z.object(update.schema).parse({ flow_session_id: 'f', expected_revision: '1', idempotency_key: 'k-12345678', operations }));
  assert.deepEqual(sent[0].operations, operations);
  // A graph read from a saved Flow carries the measured fields and must be accepted when it is sent back.
  initialGraph.parse({ nodes: [{ id: 'i', type: 'video-input', position: { x: 0, y: 0 }, data: { label: 'v', videoDuration: 8.04, videoDimensions: { w: 1080, h: 1920 } } }], edges: [] });
});

test('the new fields refuse what the API refuses', () => {
  const update = (fields) => operation.safeParse({ op: 'node.update', node_id: 'n', fields }).success;
  for (const fields of [{ imageAspectRatio: 0 }, { videoDuration: -1 }, { videoAspectRatio: '16:9' }, { videoDimensions: { w: 1080 } }, { videoDimensions: { w: 1, h: 1, d: 1 } }, { videoWidth: 1080 }]) {
    assert.equal(update(fields), false, JSON.stringify(fields));
  }
});

// The snapshot went stale because nothing compared it with the API. Runs where kolbo-api is checked out next door.
const graphFile = path.join(process.env.KOLBO_API_PATH || path.resolve(__dirname, '..', '..', 'kolbo-api'), 'src/services/flowControl/graph.js');
test('every field the API accepts is in the snapshot', { skip: !fs.existsSync(graphFile) && 'kolbo-api is not checked out' }, () => {
  const api = require(graphFile);
  const missing = (accepted, known) => accepted.filter((field) => !known.includes(field));
  assert.deepEqual(missing(api.NODE_FIELDS, contract.node_fields), []);
  assert.deepEqual(missing(api.CONFIG_FIELDS, contract.config_fields), []);
  assert.deepEqual(missing(api.SETTINGS_FIELDS, contract.settings_fields), []);
});

'use strict';

// OpenAI's plugin scanner compiles JSON-schema `pattern`s with a non-ECMAScript
// engine: one \p{...} or \u{...} escape in tools/list made every ChatGPT scan end
// with "Scan could not finish" (2026-11-23 to 2026-12-11). Keep patterns portable.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/index.js');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');

const NON_PORTABLE = /\\[pP]\{|\\u\{|\(\?<[=!]|\(\?<[A-Za-z]/;

function collect(node, where, out) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.pattern === 'string' && NON_PORTABLE.test(node.pattern)) out.push(`${where}: ${node.pattern}`);
  for (const key of Object.keys(node.patternProperties || {})) {
    if (NON_PORTABLE.test(key)) out.push(`${where}.patternProperties: ${key}`);
  }
  for (const [k, v] of Object.entries(node)) collect(v, `${where}.${k}`, out);
}

test('every tools/list pattern compiles outside ECMAScript (OpenAI plugin scan)', async () => {
  process.env.KOLBO_API_KEY = process.env.KOLBO_API_KEY || 'kolbo_live_test';
  const server = createServer({ apiKey: 'x', inlineImages: true, apps: true, commerce: false, socialPlanner: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'pattern-test', version: '1' });
  await client.connect(b);
  const { tools } = await client.listTools();
  const bad = [];
  for (const t of tools) {
    collect(t.inputSchema, `${t.name}.in`, bad);
    collect(t.outputSchema, `${t.name}.out`, bad);
  }
  await client.close();
  assert.ok(tools.length > 50);
  assert.deepEqual(bad, []);
});

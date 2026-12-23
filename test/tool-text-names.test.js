'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');

test('no tool text sends the assistant to a tool that is not in the list', async () => {
  const server = createServer({ apiKey: 'kolbo_live_test', apiBase: 'http://127.0.0.1:9/api', apps: true, socialPlanner: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(b);
  const listed = (await client.listTools()).tools;
  const names = new Set(listed.map((tool) => tool.name));
  const old = Object.getOwnPropertyNames(server._registeredTools).filter((name) => !names.has(name)).concat('shorts_cancel');
  assert.ok(old.includes('edit_video'));
  const word = new RegExp(`(?<![\\w-])(${old.join('|')})(?![\\w-])`, 'g');
  const wrong = listed.concat({ name: 'server instructions', text: client.getInstructions() })
    .flatMap((tool) => [...JSON.stringify(tool).matchAll(word)].map((m) => `${tool.name} names ${m[1]}`));
  assert.deepEqual([...new Set(wrong)], []);
  await client.close();
});

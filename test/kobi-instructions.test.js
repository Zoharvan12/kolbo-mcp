const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');

/** The instructions a host reads from the real stdio server, started the way an app starts it. */
async function stdio(host) {
  const client = new Client({ name: 'opencode', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [path.join(__dirname, '..', 'bin', 'kolbo-mcp.js')],
      env: { ...process.env, KOLBO_HOST: host, KOLBO_API_KEY: 'kolbo_live_test', KOLBO_API_URL: 'http://127.0.0.1:9/api' },
    }), { timeout: 180_000 });
    return client.getInstructions();
  } finally {
    await client.close();
  }
}

test('KOLBO_HOST=kobi gets the short block, without what Kobi already says', async () => {
  const text = await stdio('kobi');
  assert.ok(text.length < 4000, `${text.length} characters`);
  for (const gone of ['read_kolbo_skill', 'get_project_brain', 'add_brain_rule', 'create_upload_ticket', 'media_upload_widget', 'upload_font', 'do NOT launch them all at once']) {
    assert.ok(!text.includes(gone), gone);
  }
  for (const kept of ['@Name', '#Name', '@Image1', '`project_id`', '`session_id`', '_timed_out', 'get_generation_status', 'get_creative_director_status', 'generate_image_edit', 'zoom_out', 'preset_id', 'draft: true', 'learn_from_feedback']) {
    assert.ok(text.includes(kept), kept);
  }
});

test('every other host keeps the full block', async () => {
  const text = await stdio('cursor');
  for (const kept of ['START HERE', 'read_kolbo_skill', 'get_project_brain', 'create_upload_ticket', 'BATCH RULE', '13. VIDEO UPSCALE']) assert.ok(text.includes(kept), kept);
});

test('a server that embeds the tools ignores the variable: only the stdio entrypoint reads it', async (t) => {
  const before = process.env.KOLBO_HOST;
  process.env.KOLBO_HOST = 'kobi';
  t.after(() => { if (before === undefined) delete process.env.KOLBO_HOST; else process.env.KOLBO_HOST = before; });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'claude-ai', version: '1.0.0' });
  t.after(() => client.close());
  await createServer({ apiKey: 'kolbo_live_test', apps: true }).connect(a);
  await client.connect(b);
  assert.match(client.getInstructions(), /^START HERE/);
});

test('the short block names only tools that exist', () => {
  const server = createServer({ apiKey: 'kolbo_live_test', host: 'kobi' });
  const named = [...server.server._instructions.matchAll(/`((?:list|get|move|generate|learn|chat|image|video)_[a-z_]+)`/g)].map((m) => m[1]);
  assert.ok(named.length > 8);
  for (const name of named) assert.ok(server._registeredTools[name], name);
});

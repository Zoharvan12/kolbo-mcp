const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerModelTools } = require('../src/tools/models');

const usage = { caller_session_id: 'kolbo-code:1', total: 12, count: 1, by_tool: [], by_model: [], recent: [] };

function sessionUsage() {
  const calls = [];
  let tool;
  registerModelTools({ tool: (name, description, schema, run) => { if (name === 'get_session_usage') tool = { description, schema, run }; } },
    { get: async (path) => { calls.push(path); return { message: 'ok', data: usage }; } });
  return { ...tool, calls, read: async (args) => JSON.parse((await tool.run(args)).content[0].text) };
}

test.beforeEach(() => { process.env.KOLBO_CALLER_SESSION_ID = 'kolbo-code:1'; });
test.after(() => { delete process.env.KOLBO_CALLER_SESSION_ID; });

test('start_date goes to the API as startDate, and the result says what it covers', async () => {
  const tool = sessionUsage();
  const result = await tool.read({ start_date: '2026-12-22T10:00:00+02:00' });
  assert.deepEqual(tool.calls, ['/credit-usage/by-caller-session?startDate=2026-12-22T08%3A00%3A00.000Z']);
  assert.match(result.covers, /made by this app on this computer since 2026-12-22T08:00:00\.000Z, in all chats/);
  assert.match(result.covers, /model usage is not included/);
  assert.equal(result.total, 12);
});

test('without start_date the total is not presented as one chat', async () => {
  const tool = sessionUsage();
  const result = await tool.read({});
  assert.deepEqual(tool.calls, ['/credit-usage/by-caller-session']);
  assert.match(result.covers, /since it was first used, in all chats/);
  assert.equal(result.total, 12);
});

// The API ignores a date it cannot read and answers with the lifetime total.
test('a start_date that is not a date is refused instead of returning the lifetime total', async () => {
  const tool = sessionUsage();
  const result = await tool.read({ start_date: 'yesterday' });
  assert.deepEqual(tool.calls, []);
  assert.match(result.error, /start_date/);
});

test('start_date is optional and the description no longer promises the current session', () => {
  const { schema, description } = sessionUsage();
  assert.ok(z.object(schema).safeParse({}).success);
  assert.ok(z.object(schema).safeParse({ start_date: '2026-12-22' }).success);
  assert.doesNotMatch(description, /current Kolbo Code app session/);
  assert.match(description, /all chats/);
  assert.match(description, /model usage/);
});

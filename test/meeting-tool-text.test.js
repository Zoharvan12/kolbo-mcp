'use strict';
// The meeting tools must say what the API really does: times, search scope, link lifetime.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMeetingTools } = require('../src/tools/meetings');

function setup(reply = () => ({ success: true, data: {} })) {
  const tools = {};
  const calls = [];
  const client = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) => [method, async (...args) => { calls.push([method, ...args]); return reply(...args); }]));
  registerMeetingTools({ tool(name, description, shape, fn) { tools[name] = { description, shape, fn }; } }, client);
  return { tools, calls };
}

// ---- F132: a time without an offset is read as UTC; a past join time joins now
test('join and move times say that the offset is required', async () => {
  const { tools, calls } = setup();
  for (const field of [tools.send_notetaker.shape.join_at, tools.move_booking.shape.start]) {
    assert.match(field.description, /offset/);
    assert.match(field.description, /read as UTC/);
  }
  assert.match(tools.send_notetaker.shape.join_at.description, /passed.*joins? now/i);
  // A call that already started has a past join time, and joining it now is right: never refused here.
  await tools.send_notetaker.fn({ meeting_url: 'https://meet.google.com/abc-defg-hij', join_at: '2020-01-01T10:00:00' });
  assert.equal(calls[0][2].join_at, '2020-01-01T10:00:00');
});

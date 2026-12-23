'use strict';
// A slow chat reply is still being written (and paid for): the agent must get the ids to read it later.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, onFakeClock, json } = require('./support/real-server');

const routes = {
  'GET /v1/models': { success: true, models: [] },
  'POST /v1/chat': { success: true, message_id: 'm1', session_id: 's1', type: 'chat', model: 'auto', poll_interval_hint: 2 },
  'GET /v1/generate/m1/status': { success: true, state: 'processing' },
};

test('a slow reply on the connector comes back inside the host limit with its session and message id', async (t) => {
  const { call } = realServer(t, routes, { apps: true });
  const { seconds, result } = await onFakeClock(t, () => call('chat_send_message', { message: 'hi' }));
  assert.ok(seconds <= 50, `answered after ${seconds} s`);
  const out = json(result);
  assert.equal(out.state, 'processing');
  assert.equal(out._timed_out, true);
  assert.equal(out.generation_id, 'm1');
  assert.equal(out.session_id, 's1');
  assert.equal(out.message_id, 'm1');
  assert.match(out._hint, /chat_get_messages with session_id="s1"/);
  assert.match(out._hint, /NOT send the message again/);
});

test('stdio hosts keep the 150 s wait and get the same ids', async (t) => {
  const { call } = realServer(t, routes);
  const { seconds, result } = await onFakeClock(t, () => call('chat_send_message', { message: 'hi' }));
  assert.ok(seconds >= 145 && seconds <= 155, `answered after ${seconds} s`);
  assert.equal(json(result).session_id, 's1');
});

test('a finished reply keeps its shape', async (t) => {
  const { call } = realServer(t, { ...routes, 'GET /v1/generate/m1/status': { success: true, state: 'completed', result: { content: 'hello', model: 'x' } } }, { apps: true });
  const out = json(await call('chat_send_message', { message: 'hi' }));
  assert.equal(out.content, 'hello');
  assert.equal(out.session_id, 's1');
});

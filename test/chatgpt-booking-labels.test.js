'use strict';
// OpenAI's plugin scan of 2026-12-14: wrong safety labels, a sales pitch, and steering wording.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/index.js');
const { TOOL_ANNOTATIONS } = require('../src/toolAnnotations');
const KolboClient = require('../src/client');

test('booking page and meeting import tools carry the labels their behaviour needs', () => {
  for (const name of ['update_booking_profile', 'update_booking_availability', 'update_booking_branding',
    'update_booking_event_type', 'import_meetings']) {
    assert.deepEqual({ ...TOOL_ANNOTATIONS[name] }, { readOnlyHint: false, openWorldHint: true, destructiveHint: true }, name);
  }
  assert.equal(TOOL_ANNOTATIONS.create_booking_event_type.openWorldHint, true);
  assert.equal(TOOL_ANNOTATIONS.stop_meeting_import.destructiveHint, true);
});

test('the ChatGPT profile leaves add-on prices and upgrade offers out of the account quota', async (t) => {
  t.mock.method(KolboClient.prototype, 'get', async () => (
    { data: { limit: 3, used: 3, addon: 'x', addon_accounts: 5, addon_price_cents: 900, upgrade: 'Pro' } }));
  const run = async (options) => {
    const tool = createServer({ apiKey: 'x', socialPlanner: true, ...options })._registeredTools.get_social_account_quota;
    return tool.description + JSON.stringify(await (tool.handler || tool.callback)({}, {}));
  };
  assert.match(await run({}), /addon_price_cents.*upgrade/s);
  const chatgpt = await run({ commerce: false });
  assert.doesNotMatch(chatgpt, /add-?on|upgrade|price/i);
  assert.match(chatgpt, /limit/);
});

test('server instructions do not steer the model away from other services', () => {
  const text = createServer({ apiKey: 'x' }).server._instructions;
  assert.doesNotMatch(text, /Kolbo owns this|third-party host|â€/);
  assert.match(text, /create_upload_ticket/);
});

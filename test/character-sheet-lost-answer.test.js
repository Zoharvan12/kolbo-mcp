'use strict';
// The sheet route answers inline and a sheet can take longer than a chat app waits. The server still finishes,
// saves the file and charges: the error must say so and where the sheet is, or the agent pays for a second one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');
const { mount } = require('./_card');

const ROUTE = 'POST /v1/visual-dna/character-sheet';
const args = { image_urls: ['https://x.test/me.jpg'] };
const sheet = { success: true, character_sheet_url: 'https://x.test/sheet.jpg', credits_used: 9 };
const recovers = (err) => {
  assert.match(err.message, /charged/);
  assert.match(err.message, /Do NOT call this tool again/);
  assert.match(err.message, /list_media/);
  assert.doesNotMatch(err.message, /get_generation_status|KOLBO_HTTP_TIMEOUT_MS/);
  return true;
};
// Answers after `ms`, or stops when the client gives up.
const answersAfter = (ms) => (_body, _nth, { signal }) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => resolve(sheet), ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); });
});

test('a lost answer says the sheet may still be charged and where to find it', async (t) => {
  for (const answer of [
    { status: 524, raw: '<html>524: A timeout occurred</html>' },
    { status: 200, raw: '{"success":true,"char' },
    () => { throw new TypeError('fetch failed'); },
  ]) {
    const { call, calls } = realServer(t, { [ROUTE]: answer });
    await assert.rejects(call('generate_character_sheet', args), recovers);
    assert.equal(calls.length, 1);
  }
});

test('the hosted connector answers inside its own wait window', async (t) => {
  process.env.KOLBO_MCP_WAIT_MS = '60';
  t.after(() => { delete process.env.KOLBO_MCP_WAIT_MS; });
  const hosted = realServer(t, { [ROUTE]: answersAfter(1500) }, { apps: true });
  await assert.rejects(hosted.call('generate_character_sheet', args), recovers);
  const local = realServer(t, { [ROUTE]: answersAfter(200) });
  assert.equal(json(await local.call('generate_character_sheet', args)).character_sheet_url, sheet.character_sheet_url);
});

test('a refusal from the server stays as it is', async (t) => {
  const refused = realServer(t, { [ROUTE]: { status: 500, body: { success: false, error: 'Could not read this photo' } } });
  await assert.rejects(refused.call('generate_character_sheet', args), (err) => err.message === 'Could not read this photo');
  const offline = realServer(t, { [ROUTE]: () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
  await assert.rejects(offline.call('generate_character_sheet', args), (err) => /Could not reach Kolbo/.test(err.message) && !/charged/.test(err.message));
});

test('the card shows a lost answer as not confirmed, without a button that makes a second sheet', async (t) => {
  const { call } = realServer(t, { [ROUTE]: { status: 524, raw: '<html></html>' } });
  const { message } = await call('generate_character_sheet', args).then(() => ({}), (err) => err);
  const card = mount({});
  await card.input('generate_character_sheet', args);
  await card.deliver({ isError: true, content: [{ type: 'text', text: message }] });
  assert.equal(card.chip(), 'Not confirmed');
  assert.doesNotMatch(card.text('actions'), /Try Again/);
});

test('the description says what to do when the chat app gives up first', (t) => {
  assert.match(realServer(t, {}).tool('generate_character_sheet').description, /times out.*list_media/s);
});

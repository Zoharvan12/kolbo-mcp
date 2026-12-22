'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fontUploadWidgetHtml } = require('../src/apps/widgets/fontUpload');
const { mountCard, file } = require('./helpers/card-dom');

const ID = 'a'.repeat(24), FONT = 'b'.repeat(24);
const json = (status, body) => async () => ({ ok: status < 300, status, json: async () => (typeof body === 'string' ? JSON.parse(body) : body) });
const toolResult = (data) => Promise.resolve({ content: [{ type: 'text', text: JSON.stringify({ data }) }] });
const refuse = () => Promise.reject(new Error('Method not found'));

function open({ result, ...options } = {}) {
  const card = mountCard(fontUploadWidgetHtml(), { fetch: json(202, { data: { id: ID, status: 'processing' } }), ...options });
  card.result(result || { structuredContent: {
    widget: 'font-upload', upload_url: 'https://upload-api.kolbo.ai/api/v1/fonts/ticket-upload', token: 'A'.repeat(43),
    expires_at: new Date(card.now() + 600000).toISOString(),
  } });
  return card;
}
async function pick(card, chosen = file('Heebo.ttf', 3000)) {
  const input = card.el('font');
  input.files = [chosen];
  input.onchange();
  await card.flush();
}

test('the card follows the upload until the font is ready, then lets the user hand it over', async () => {
  let polls = 0;
  const card = open({ host: { callTool: () => toolResult(++polls < 3 ? { id: ID, status: 'processing' } : { id: ID, status: 'ready', font_id: FONT }) } });
  await pick(card);
  assert.equal(card.text('status'), 'Uploaded. Preparing your font…');
  await card.tick(60000);
  assert.deepEqual(card.names('callTool')[0].slice(0, 2), ['get_font_upload_status', { upload_id: ID }]);
  assert.equal(polls, 3, 'polling stops once the font is ready');
  assert.equal(card.text('status'), 'Heebo.ttf is ready in My Fonts.');
  assert.ok(card.names('updateModelContext').at(-1)[0].includes(FONT));
  await card.click('#tell');
  assert.ok(card.names('insertText')[0][0].includes(FONT));
  assert.match(card.text('next'), /Added to your message/);
});

test('a host that refuses the background note does not turn a good upload into an error', async () => {
  const card = open({ host: { updateModelContext: refuse, callTool: () => toolResult({ id: ID, status: 'ready', font_id: FONT }) } });
  await pick(card);
  await card.tick(10000);
  assert.equal(card.text('status'), 'Heebo.ttf is ready in My Fonts.');
});

test('a host that cannot check the font from the card offers to tell the assistant', async () => {
  for (const callTool of [refuse, () => Promise.resolve({ isError: true, content: [{ type: 'text', text: 'Not supported' }] })]) {
    const card = open({ host: { callTool, insertText: refuse } });
    await pick(card);
    await card.tick(30000);
    assert.equal(card.names('callTool').length, 2);
    assert.match(card.text('status'), /^Uploaded to My Fonts\. Tell the assistant/);
    await card.click('#tell');
    assert.ok(card.names('sendMessage')[0][0].includes(ID));
    assert.equal(card.text('next'), 'Sent. Continuing...');
  }
});

test('a font that cannot be prepared says why, and a queue that never moves stops being polled', async () => {
  const bad = open({ host: { callTool: () => toolResult({ id: ID, status: 'failed', error: 'This font has no usable letters' }) } });
  await pick(bad);
  await bad.tick(10000);
  assert.equal(bad.text('status'), 'This font has no usable letters. Ask the assistant for a new font upload card.');

  const stuck = open({ host: { callTool: () => toolResult({ id: ID, status: 'processing' }) } });
  await pick(stuck);
  await stuck.tick(3600000);
  assert.ok(stuck.names('callTool').length < 100);
  assert.match(stuck.text('status'), /Tell the assistant/);
});

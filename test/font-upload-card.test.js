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

const locked = (card) => [card.el('font').disabled, card.el('external').disabled];

test('a broken connection or a broken answer reads as plain words with a next step', async () => {
  const next = 'The upload did not finish. Ask the assistant for a new font upload card.';
  for (const fetch of [() => Promise.reject(new TypeError('Failed to fetch')), json(502, '<html>Bad gateway</html>')]) {
    const card = open({ fetch });
    await pick(card);
    assert.equal(card.text('status'), next);
    assert.deepEqual(locked(card), [true, true], 'the one-use ticket may be spent, so another try here would only fail');
  }
  const full = open({ fetch: json(429, { success: false, error: 'Font upload limit reached; remove unused fonts' }) });
  await pick(full);
  assert.equal(full.text('status'), 'Font upload limit reached; remove unused fonts. Ask the assistant for a new font upload card.');
});

test('a card that could not be prepared says why at once', () => {
  const failed = open({ result: { isError: true, content: [{ type: 'text', text: 'Finish an existing upload before requesting another ticket' }] } });
  assert.equal(failed.text('status'), 'Finish an existing upload before requesting another ticket');
  assert.deepEqual(locked(failed), [true, true]);

  // Some apps give the card only the text of the result.
  const textOnly = open({ result: { content: [{ type: 'text', text: 'Choose a font in the upload card.' }] } });
  assert.match(textOnly.text('status'), /could not be prepared/);

  // Still running: nothing to say yet, and the real result opens the card.
  const early = open({ result: { content: [{ type: 'text', text: '' }] } });
  assert.equal(early.text('status'), '');
  assert.deepEqual(locked(early), [false, false]);
});

test('an expired card says what to do, a wrong file can be corrected, and the browser route keeps the card open', async () => {
  const card = open();
  await pick(card, file('notes.txt'));
  assert.match(card.text('status'), /OTF, TTF or WOFF2/);
  await card.click('#external');
  assert.match(card.names('openLink')[0][0], /upload-ui#ticket=/);
  assert.deepEqual(locked(card), [false, false]);
  await card.tick(700000);
  await pick(card);
  assert.equal(card.text('status'), 'This upload window expired. Ask the assistant for a new font upload card.');
  assert.equal(card.names('fetch').length, 0);
});

test('the font card uses the Kolbo header, drop box and buttons, and takes a dropped font', async () => {
  const card = open();
  assert.ok(card.$('#logo').children.length, 'no Kolbo mark');
  assert.equal(card.$('.k-title').textContent, 'Upload to My Fonts');
  assert.ok(card.$$('button').every((b) => b.classList.contains('k-btn')), 'a browser default button is left');
  const input = card.el('font');
  assert.equal(input.style.opacity, '0', 'the raw file control is visible');
  assert.equal(input.getAttribute('aria-label'), 'Choose font');

  card.drop([file('A.ttf'), file('B.ttf')]);
  assert.equal(card.text('status'), 'One font per card. Choose a single file.');
  assert.ok(card.el('status').classList.contains('k-error'));
  card.drop([file('A.ttf')]);
  card.drop([file('A.ttf')]);
  await card.flush();
  assert.equal(card.names('fetch').length, 1, 'a second drop must not send the one-use ticket again');
  assert.equal(card.text('status'), 'Uploaded. Preparing your font…');
  assert.ok(!card.el('status').classList.contains('k-error'));
});

test('a slow "could not open the browser" answer does not replace the upload status', async () => {
  let fail;
  const card = open({ host: { openLink: () => new Promise((_, reject) => { fail = reject; }) } });
  await card.click('#external');
  await pick(card);
  fail(new Error('The host did not answer'));
  await card.flush();
  assert.equal(card.text('status'), 'Uploaded. Preparing your font…');
});

test('right-to-left pages and the light theme: logo at the far end, sentences in order, readable errors', async () => {
  const card = open({ fetch: json(422, { success: false, error: 'הקובץ אינו גופן תקין.' }) });
  assert.ok(card.$('.k-spacer'), 'the logo sticks to the title in right-to-left');
  await pick(card);
  assert.equal(card.el('status').querySelector('span').getAttribute('dir'), 'auto');
  assert.match(fontUploadWidgetHtml(), /#status\.k-error \{ color: var\(--error-text, var\(--text\)\); \}/);
});

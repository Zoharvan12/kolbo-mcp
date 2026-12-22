'use strict';
// The upload card must not offer a way that can only fail.
const test = require('node:test');
const assert = require('node:assert/strict');
const { uploadWidgetHtml } = require('../src/apps/widgets/upload');
const { mountCard, file } = require('./helpers/card-dom');

function open(options) {
  const card = mountCard(uploadWidgetHtml(), options);
  card.result({ structuredContent: {
    widget: 'upload', title: 'Upload', upload_url: 'https://upload-api.kolbo.ai/mcp/upload', token: 't',
    expires_at: card.now() + 60000, max_files: 20, max_mb: { image: 50, video: 2048, audio: 200, document: 50 },
  } });
  return card;
}

test('R36: a card that expires while open sends nobody to the full-screen page', async () => {
  const card = open();
  await card.click('#btn-external');
  assert.equal(card.names('openLink').length, 1, 'it works until then');
  await card.tick(61000);
  await card.click('#btn-external');
  assert.equal(card.names('openLink').length, 1, 'a dead upload page was opened');
  assert.match(card.text('notice'), /^This upload window expired\. Ask the assistant for a new upload card\.$/);
  assert.equal(card.text('actions'), '', 'the button is still there');
});

test('R36: on a phone both ways in are gone after expiry', async () => {
  const card = open({ userAgent: 'iPhone' });
  assert.equal(card.text('actions'), 'Open uploader Try in-chat picker');
  await card.tick(61000);
  await card.click('#drop');
  assert.equal(card.names('openLink').length, 0);
  assert.equal(card.text('actions'), '');
});

test('R36: finished files can still be used after expiry, only the ways to add more go', async () => {
  const card = open();
  card.drop([file('a.png')]); card.xhrs[0].ok();
  assert.match(card.text('actions'), /^Use this file Add more Full-screen$/);
  await card.tick(61000);
  await card.click('#btn-external');
  assert.equal(card.names('openLink').length, 0);
  assert.equal(card.text('actions'), 'Use this file');
  await card.click('#btn-use');
  assert.equal(card.names('insertText').length, 1);
});

test('R37: a type or size the server refuses every time gets no retry', () => {
  for (const [status, error] of [[415, 'File type not supported: image/svg+xml'], [413, 'File is too large']]) {
    const card = open();
    card.drop([file('logo.svg', 1000, 'image/svg+xml'), file('ok.png')]);
    card.xhrs[0].reply(status, { success: false, error });
    assert.ok(card.text('rows').includes(error), 'the reason is shown');
    assert.equal(card.$$('[data-retry]').length, 0, status + ' still offers retry');
    assert.equal(card.$$('[data-remove]').length, 1);
    card.xhrs[1].reply(500, { success: false, error: 'Storage is busy' });
    assert.equal(card.$$('[data-retry]').length, 1, 'a passing fault can still be retried');
  }
});

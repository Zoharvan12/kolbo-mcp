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

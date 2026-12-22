'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { uploadWidgetHtml } = require('../src/apps/widgets/upload');
const { mountCard, file } = require('./helpers/card-dom');

function open(config = {}, options) {
  const card = mountCard(uploadWidgetHtml(), options);
  card.result({ structuredContent: {
    widget: 'upload', title: 'Upload', upload_url: 'https://upload-api.kolbo.ai/mcp/upload', token: 't',
    expires_at: card.now() + 900000, max_files: 20, max_mb: { image: 50, video: 2048, audio: 200, document: 50 }, ...config,
  } });
  return card;
}
const pngs = (n) => Array.from({ length: n }, (_, i) => file(`p${i + 1}.png`));
/** Answer every waiting upload until the queue is empty. */
const finishAll = (card) => { for (let i = 0; i < card.xhrs.length; i++) if (!card.xhrs[i].status) card.xhrs[i].ok(); };

test('files over the limit are named as not added, and the line goes away on the next pick', () => {
  const card = open({ max_files: 3 });
  card.drop(pngs(5));
  finishAll(card);
  assert.equal(card.xhrs.length, 3);
  assert.equal(card.text('notice'), 'Only 3 files per upload. 2 were not added.');
  const roomy = open({ max_files: 3 });
  roomy.drop(pngs(4));
  assert.equal(roomy.text('notice'), 'Only 3 files per upload. 1 was not added.');
  roomy.drop([]);
  assert.equal(roomy.text('notice'), '');
});

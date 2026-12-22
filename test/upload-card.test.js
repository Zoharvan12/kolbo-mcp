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

test('a file added after "Use" can be used too, without repeating the first one', async () => {
  const card = open();
  card.drop([file('a.png')]);
  card.xhrs[0].ok();
  await card.click('#btn-use');
  assert.match(card.text('actions'), /Added to your message/);
  card.drop([file('b.png')]);
  assert.match(card.text('actions'), /Uploading/);
  card.xhrs[1].ok();
  assert.match(card.text('actions'), /^Use this file/);
  await card.click('#btn-use');
  const sent = card.names('insertText').map(([text]) => text);
  assert.equal(sent.length, 2);
  assert.match(sent[1], /b\.png/);
  assert.doesNotMatch(sent[1], /a\.png/);
});

test('a failed file added after "Use" does not leave the card on "Uploading"', async () => {
  const card = open();
  card.drop([file('a.png')]);
  card.xhrs[0].ok();
  await card.click('#btn-use');
  card.drop([file('b.png')]);
  card.xhrs[1].reply(500, { success: false, error: 'Storage is busy' });
  assert.doesNotMatch(card.text('actions'), /Uploading/);
  assert.match(card.text('rows'), /Storage is busy/);
});

test('"Use" hands files over once per click, and offers them again when no host path works', async () => {
  const twice = open();
  twice.drop([file('a.png')]);
  twice.xhrs[0].ok();
  const button = twice.$('#btn-use');
  button.click(); button.click();
  await twice.flush();
  assert.equal(twice.names('insertText').length, 1);

  const deaf = open({}, { host: { insertText: () => new Promise(() => {}), sendMessage: () => new Promise(() => {}) } });
  deaf.drop([file('a.png')]);
  deaf.xhrs[0].ok();
  await deaf.click('#btn-use');
  await deaf.tick(4000);
  assert.match(deaf.text('actions'), /Copy the URLs/);
  deaf.drop([file('b.png')]);
  deaf.xhrs[1].ok();
  assert.match(deaf.text('actions'), /^Use these 2 files/);
});

test('when the window expires, waiting files fail and the finished ones stay usable', async () => {
  const card = open({ expires_at: Date.UTC(2026, 11, 22) + 2500 });
  card.drop(pngs(4));
  await card.tick(3500);
  card.xhrs[0].ok(); card.xhrs[1].ok();
  assert.equal(card.xhrs.length, 2, 'nothing starts after expiry');
  assert.doesNotMatch(card.text('rows'), /queued/);
  assert.equal(card.text('rows').match(/Upload window expired/g).length, 2);
  assert.match(card.text('actions'), /^Use these 2 files/);
  assert.match(card.text('notice'), /This upload window expired/);
  assert.equal(card.$$('[data-retry]').length, 0, 'an expired file cannot be retried here');
});

test('retry after expiry keeps the button for the finished file', async () => {
  const card = open();
  card.drop([file('ok.png'), file('bad.png')]);
  card.xhrs[0].ok(); card.xhrs[1].reply(500, { success: false, error: 'x' });
  await card.tick(900001);
  await card.click('[data-retry]');
  assert.match(card.text('actions'), /^Use this file/);
  assert.match(card.text('rows'), /Upload window expired/);
});

test('the assistant is told about every finished file, not only the last one', async () => {
  const card = open();
  card.drop(pngs(3));
  finishAll(card);
  await card.flush();
  const last = card.names('updateModelContext').at(-1)[0];
  for (const name of ['p1.png', 'p2.png', 'p3.png']) assert.ok(last.includes('https://media.kolbo.ai/x/' + name), name + ' is missing from: ' + last);
});

test('a host that refuses the background note does not break the upload', async () => {
  const card = open({}, { host: { updateModelContext: () => Promise.reject(new Error('Method not found')) } });
  card.drop([file('a.png')]);
  card.xhrs[0].ok();
  await card.flush();
  assert.match(card.text('actions'), /^Use this file/);
});

test('the card never names one chat app: it is shown in all of them', async () => {
  const script = uploadWidgetHtml().split('<script>').at(-1).replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(script, /Claude/);

  const card = open({ upload_ui_url: 'https://upload-api.kolbo.ai/mcp/upload-ui' }, { host: { insertText: () => Promise.reject(new Error('unsupported')) } });
  await card.click('#btn-external');
  assert.match(card.text('notice'), /paste the copied message into the chat/);
  card.drop([file('a.png')]);
  card.xhrs[0].ok();
  await card.click('#btn-use');
  assert.equal(card.text('actions'), 'Sent. Continuing...');
});

test('a ticket the server no longer accepts closes the card instead of sending people to another app', () => {
  const card = open();
  card.drop(pngs(3));
  card.xhrs[0].ok();
  card.xhrs[1].reply(401, { success: false, error: 'Invalid or expired upload ticket — ask Claude to reopen the upload widget.' });
  assert.doesNotMatch(card.text(), /Claude/);
  assert.match(card.text('rows'), /p2\.png 1KB Upload window expired/);
  assert.match(card.text('notice'), /Ask the assistant for a new upload card/);
  card.xhrs[2].ok();
  assert.match(card.text('actions'), /^Use these 2 files/);
});

test('a file the card rejected cannot be pushed through with retry', () => {
  const card = open({ kinds: ['image'], max_mb: { image: 1 } });
  card.drop([file('notes.pdf'), file('big.png', 2e6), file('ok.png')]);
  assert.match(card.text('rows'), /Unsupported file type.*limited to 1MB/);
  assert.equal(card.$$('[data-retry]').length, 0);
  card.xhrs[0].reply(500, { success: false, error: 'Storage is busy' });
  assert.equal(card.$$('[data-retry]').length, 1, 'a failed upload can still be retried');
  assert.equal(card.xhrs.length, 1);
});

test('a wrong file does not use up the only slot, and rows can be removed', async () => {
  const card = open({ max_files: 1, kinds: ['document'] });
  card.drop([file('photo.png')]);
  assert.match(card.text('rows'), /Unsupported file type/);
  card.drop([file('brief.pdf')]);
  assert.deepEqual(card.xhrs.map((x) => x.name), ['brief.pdf']);
  assert.equal(card.$$('[data-remove]').length, 1, 'a file on its way has no remove button');
  await card.click('[data-remove]');
  card.xhrs[0].ok();
  assert.equal(card.text('rows'), 'brief.pdf 1KB uploaded');
  assert.equal(card.text('count-chip'), '1/1 uploaded');
});

test('removing a waiting file frees its slot, and removing the last row brings the first screen back', async () => {
  const card = open({ max_files: 3 });
  card.drop(pngs(3));
  assert.equal(card.$('[data-remove]').getAttribute('aria-label'), 'Remove p3.png');
  await card.click('[data-remove]');
  card.drop([file('late.png')]);
  finishAll(card);
  assert.deepEqual(card.xhrs.map((x) => x.name), ['p1.png', 'p2.png', 'late.png']);

  const empty = open();
  empty.drop([file('virus.exe')]);
  await empty.click('[data-remove]');
  assert.equal(empty.text('rows'), '');
  assert.equal(empty.text('actions'), 'Open full-screen uploader');
});

test('a fully sent file shows "Processing" and is given time to be saved', async () => {
  const card = open();
  card.drop([file('movie.mp4', 3e6)]);
  const [xhr] = card.xhrs;
  xhr.progress(3e6, 3e6); xhr.allSent();
  assert.match(card.text('rows'), /Processing/);
  await card.tick(120000);
  assert.ok(!xhr.aborted, 'the server is still saving the file');
  await card.tick(600000);
  assert.ok(xhr.aborted, 'a server that never answers still ends the row');
  assert.match(card.text('rows'), /did not confirm this file.*retry/);
});

test('an upload that stops moving part way still ends after 90 seconds', async () => {
  const card = open();
  card.drop([file('movie.mp4', 3e6)]);
  card.xhrs[0].progress(1e5, 3e6);
  await card.tick(100000);
  assert.ok(card.xhrs[0].aborted);
  assert.match(card.text('rows'), /Upload stalled/);
});

test('a failed row keeps the file name on its own line, with the reason under it', () => {
  const card = open();
  card.drop([file('a-very-long-file-name-from-the-camera-roll-2026.mov', 3000)]);
  card.xhrs[0].onerror();
  const [nameLine, reason] = card.el('rows').children[0].children;
  assert.equal(nameLine.visibleText(), 'a-very-long-file-name-from-the-camera-roll-2026.mov 3KB retry');
  assert.match(reason.visibleText(), /^Network error/);
});

const LIMITED = { success: false, error: 'Too many uploads — the limit is 40 per 60s. Retry in 50s.', limit: 40, window_seconds: 60, retry_after_seconds: 50 };

test('files over the per-minute limit wait and continue without a click', async () => {
  const card = open({ max_files: 50 });
  card.drop(pngs(45));
  for (let i = 0; i < card.xhrs.length; i++) { if (i < 40) card.xhrs[i].ok(); else card.xhrs[i].reply(429, LIMITED); }
  assert.equal(card.xhrs.length, 42, 'nothing is sent while the limit holds');
  assert.equal(card.$$('[data-retry]').length, 0);
  assert.match(card.text('rows'), /p45\.png 1KB waiting/);
  assert.match(card.text('actions'), /upload limit/);
  await card.tick(51000);
  finishAll(card);
  assert.equal(card.text('count-chip'), '45/45 uploaded');
  assert.match(card.text('actions'), /^Use these 45 files/);
});

test('waiting for the limit ends: after a few refusals, or when the window expires', async () => {
  const refused = open();
  refused.drop([file('a.png')]);
  for (let i = 0; i < refused.xhrs.length; i++) { refused.xhrs[i].reply(429, LIMITED); await refused.tick(51000); }
  assert.equal(refused.xhrs.length, 4);
  assert.match(refused.text('rows'), /retry Too many uploads/);

  const late = open({ expires_at: Date.UTC(2026, 11, 22) + 20000 });
  late.drop([file('a.png'), file('b.png')]);
  late.xhrs[0].ok(); late.xhrs[1].reply(429, LIMITED);
  await late.tick(51000);
  assert.equal(late.xhrs.length, 2);
  assert.match(late.text('rows'), /Upload window expired/);
  assert.match(late.text('actions'), /^Use this file/);
});

test('keyboard and screen reader users can find the upload area', () => {
  const card = open();
  const picker = card.el('picker');
  assert.equal(picker.getAttribute('aria-label'), 'Choose files to upload');
  const siblings = picker.parentNode.children.filter((n) => n.tagName);
  assert.equal(siblings[siblings.indexOf(picker) + 1], card.el('drop'), 'the focus style needs the drop box right after the picker');
  assert.match(uploadWidgetHtml(), /#picker:focus-visible \+ #drop \{ outline: 2px solid var\(--brand\)/);
});

test('an expired card offers no button that leads nowhere', async () => {
  const card = open({ expires_at: Date.UTC(2026, 11, 22) + 5000 });
  card.drop(pngs(3));
  await card.tick(6000);
  finishAll(card);
  assert.match(card.text('actions'), /^Use these 2 files/);
  assert.equal(card.$('#btn-more'), null);
  assert.equal(card.$('#btn-external'), null);

  const none = open({ expires_at: Date.UTC(2026, 11, 22) + 5000 });
  none.drop([file('a.png')]);
  await none.tick(6000);
  none.xhrs[0].reply(500, { success: false, error: 'Storage is busy' });
  assert.equal(none.$('#btn-external'), null);
});

test('a failure reason in Hebrew or Arabic reads in its own direction', () => {
  const card = open();
  card.drop([file('a.png')]);
  card.xhrs[0].reply(500, { success: false, error: 'השרת עמוס.' });
  assert.equal(card.$('.k-error').querySelector('span').getAttribute('dir'), 'auto');
});

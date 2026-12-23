'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMediaTools } = require('../src/tools/media');
const { registerModelTools } = require('../src/tools/models');

const TICKET = {
  token: 'ticket-1', upload_url: 'https://uploads.example.test/mcp/upload', upload_ui_url: 'https://uploads.example.test/mcp/upload-ui',
  expires_in: 900, accepted: 'images', max_file_mb: { image: 50, video: 100 }, rate_limit: { max_uploads: 40, per_seconds: 60 },
};
const PLANS = { credits: { total: 12 }, current_plan: { name: 'Free' }, plans: [{ name: 'Pro', price: 20 }], credit_packs: [], pricing_url: 'https://app.kolbo.ai/pricing' };

function call(register, name, client, options, args = {}) {
  let handler;
  register({ tool(tool, ...rest) { if (tool === name) handler = rest.at(-1); } }, client, options);
  return handler(args);
}
const upload = (options, args) => call(registerMediaTools, 'media_upload_widget', { post: async () => TICKET }, options, args);
const plans = (options) => call(registerModelTools, 'show_plans', { get: async () => PLANS }, options);
const textOf = (res) => JSON.parse(res.content[0].text);
const CARD_IS_SHOWN = /card is (now )?(shown|rendered)|WAIT for them/i;

// F107 / F179: an app that never said it can show cards must not be told one is on screen.
test('upload tool gives an app without cards everything it needs to upload', async () => {
  const res = await upload({}, { purpose: 'צלם את המוצר', media_types: ['image'], max_files: 3, project_id: 'p1' });
  for (const payload of [textOf(res), res.structuredContent]) {
    assert.equal(payload.upload_url, TICKET.upload_url);
    assert.equal(payload.token, TICKET.token);
    assert.match(payload.how_to_upload.example, /curl -X POST/);
    assert.doesNotMatch(payload.instructions, CARD_IS_SHOWN);
    assert.match(payload.instructions, /upload_page_url/);
    // The full page reads its settings from the # part, the same way the card builds it.
    const [page, hash] = payload.upload_page_url.split('#');
    assert.equal(page, TICKET.upload_ui_url);
    const cfg = JSON.parse(Buffer.from(hash, 'base64url').toString('utf8'));
    assert.equal(cfg.title, 'צלם את המוצר');
    assert.equal(cfg.token, TICKET.token);
    assert.equal(cfg.upload_url, TICKET.upload_url);
    assert.deepEqual(cfg.kinds, ['image']);
    assert.equal(cfg.max_files, 3);
    assert.equal(cfg.project_id, 'p1');
    assert.ok(cfg.expires_at > Date.now());
    // "Call media_upload_widget instead" would send the agent in a circle.
    assert.doesNotMatch(JSON.stringify(payload), /call `media_upload_widget`/);
  }
  const text = textOf(res);
  assert.equal(text.status, 'upload_widget_opened', 'the published status stays');
  // Kolbo Code builds the card from the text alone; it needs the same fields the card reads.
  assert.equal(text.widget, 'upload');
  assert.equal(text.upload_ui_url, TICKET.upload_ui_url);
  assert.deepEqual(text.kinds, ['image']);
  assert.deepEqual(text.max_mb, TICKET.max_file_mb);
});

test('upload tool text is unchanged on an app that shows cards', async () => {
  const res = await upload({ apps: true });
  assert.deepEqual(textOf(res), {
    status: 'upload_widget_opened',
    instructions: 'An upload card is now shown to the user. WAIT for them to upload — the uploaded file URLs will arrive in a follow-up message (or in the model context). Do not guess URLs.',
    accepted: 'images',
    expires_in_seconds: 900,
  });
  // These hosts hand the model structuredContent only, so the same words live there too.
  assert.match(res.structuredContent.instructions, /WAIT for them/);
  assert.equal(res.structuredContent.widget, 'upload');
});

test('plans tool tells an app without cards to state the prices and give the link', async () => {
  const res = await plans({});
  for (const hint of [textOf(res)._hint, res.structuredContent._hint]) {
    assert.doesNotMatch(hint, /card is rendered|do NOT paste/i);
    assert.match(hint, /price/i);
    assert.match(hint, /pricing_url/);
  }
  assert.match(textOf(await plans({ apps: true }))._hint, /^A plans card is rendered for the user\./);
});

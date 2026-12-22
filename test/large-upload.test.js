'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerMediaTools } = require('../src/tools/media');
const { resolvePurpose, PART_PAGE } = require('../src/tools/large-upload');

function harness(reply) {
  const tools = new Map(), calls = [];
  const client = Object.fromEntries(['post', 'get', 'delete', 'postMultipart'].map(method => [method, async (...args) => {
    calls.push({ method, args });
    return reply(method, ...args);
  }]));
  registerMediaTools({ tool(name, description, schema, handler) { tools.set(name, { description, schema, handler }); } }, client);
  return { tools, calls };
}

const parts = (n) => Array.from({ length: n }, (_, i) => ({ part_number: i + 1, url: `https://bucket.example/p${i + 1}?sig` }));

test('purpose and retention resolve to one large-upload purpose', () => {
  assert.equal(resolvePurpose({ retention: 'temp' }), 'social-publish');
  assert.equal(resolvePurpose({ purpose: 'review', retention: 'persistent' }), 'review');
  assert.throws(() => resolvePurpose({ purpose: 'review', retention: 'temp' }));
  assert.throws(() => resolvePurpose({ retention: 'persistent' }));
  assert.throws(() => resolvePurpose({ purpose: 'nope' }));
});

test('create_upload_ticket with a large file starts a multipart upload and pages part URLs', async () => {
  const { tools, calls } = harness((method) => ({ success: true, data: {
    upload_id: 'u1', purpose: 'social-publish', retention: 'temp', size: 1730422908,
    part_size: 16777216, part_count: 104, parts: parts(104), parts_expire_in: 43200,
  } }));
  const out = JSON.parse((await tools.get('create_upload_ticket').handler({ retention: 'temp', filename: 'WN_v11_4k.mp4', size_bytes: 1730422908 })).content[0].text);
  assert.deepEqual(calls[0].args.slice(0, 2), ['/v1/uploads/large', {
    purpose: 'social-publish', filename: 'WN_v11_4k.mp4', size: 1730422908,
    review_asset_id: undefined, review_asset_name: undefined, project_id: undefined, review_collection_id: undefined, note: undefined,
  }]);
  assert.equal(out.upload_id, 'u1');
  assert.equal(out.parts.length, PART_PAGE, 'never dumps hundreds of URLs into context');
  assert.match(out.how_to_upload.more_parts, /finish_large_upload/);
  assert.match(out.how_to_upload.then, /publish_social_post/);
});

test('create_upload_ticket without large args is the old ticket, unchanged', async () => {
  const { tools, calls } = harness(() => ({ token: 't', upload_url: 'https://upload.kolbo.ai/mcp/upload', expires_in: 900 }));
  const out = JSON.parse((await tools.get('create_upload_ticket').handler({})).content[0].text);
  assert.equal(calls[0].args[0], '/v1/media/upload-ticket');
  assert.equal(out.status, 'upload_ticket_created');
});

test('finish_large_upload routes status / complete / cancel', async () => {
  const { tools, calls } = harness((method) => ({ data: { upload_id: 'u1', status: method === 'post' ? 'complete' : 'uploading', parts: parts(60), uploaded_parts: parts(40) } }));
  const finish = tools.get('finish_large_upload').handler;
  const st = JSON.parse((await finish({ upload_id: 'u1', action: 'status', part_numbers: [26, 27] })).content[0].text);
  assert.equal(calls[0].args[0], '/v1/uploads/large/u1?part_numbers=26,27');
  assert.equal(st.parts.length, PART_PAGE);
  assert.equal(st.uploaded_parts, 40);
  await finish({ upload_id: 'u1', action: 'complete' });
  assert.deepEqual(calls[1].args, ['/v1/uploads/large/u1/complete', {}]);
  await finish({ upload_id: 'u1', action: 'cancel' });
  assert.equal(calls[2].method, 'delete');
});

test('a meeting recording starts as a private upload and points at create_meeting_from_upload', async () => {
  const { tools, calls } = harness(() => ({ data: {
    upload_id: 'm1', purpose: 'meeting', retention: 'persistent', size: 1000, part_size: 16777216, part_count: 1, parts: parts(1), parts_expire_in: 43200,
  } }));
  const out = JSON.parse((await tools.get('create_upload_ticket').handler({ purpose: 'meeting', filename: 'call.mp3', size_bytes: 1000 })).content[0].text);
  assert.equal(calls[0].args[1].purpose, 'meeting');
  assert.match(out.how_to_upload.then, /create_meeting_from_upload/);
  assert.doesNotMatch(out.how_to_upload.then, /carries media_id/);
});

test('upload_media never puts a private recording in the public library', async () => {
  const { tools, calls } = harness(() => ({}));
  const upload = tools.get('upload_media').handler;
  await assert.rejects(upload({ source: 'https://example.com/call.mp3', purpose: 'meeting' }), /create_upload_ticket/);
  await assert.rejects(upload({ source_base64: 'AAAA', filename: 'call.mp3', purpose: 'meeting' }), /create_upload_ticket/);
  assert.equal(calls.length, 0);
});

test('upload_media refuses a review or publish-only upload it cannot do, before anything is sent', async (t) => {
  const { tools, calls } = harness(() => ({}));
  const upload = tools.get('upload_media').handler;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-up-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const small = path.join(dir, 'cut2.mp4');
  fs.writeFileSync(small, 'x');
  const b64 = { source_base64: 'AAAA', filename: 'cut2.mp4' };
  const review = /Nothing was uploaded.*add_review_version/;
  for (const args of [{ ...b64, purpose: 'review' }, { ...b64, review_asset_id: 'a1' }, { ...b64, review_asset_name: 'Cut' },
    { source: 'https://media.kolbo.ai/x.mp4', purpose: 'review', review_asset_id: 'a1' }, { source: small, review_asset_id: 'a1' }]) {
    await assert.rejects(upload(args), review, JSON.stringify(args));
  }
  const temp = /Nothing was uploaded.*create_upload_ticket/;
  for (const args of [{ ...b64, purpose: 'social-publish' }, { ...b64, retention: 'temp' }, { source: 'https://media.kolbo.ai/x.mp4', purpose: 'social-publish' }]) {
    await assert.rejects(upload(args), temp, JSON.stringify(args));
  }
  // A mistyped path says so instead.
  await assert.rejects(upload({ source: path.join(dir, 'nope.mp4'), purpose: 'review' }), /Local file not found/);
  assert.equal(calls.length, 0);
});

test('upload_media still stores the purposes that mean the media library', async () => {
  const { tools, calls } = harness(() => ({ media: { id: 'm1' } }));
  for (const args of [{}, { purpose: 'video-tool' }, { purpose: 'shorts-source' }, { purpose: 'transcription' }, { purpose: 'transcription', retention: 'persistent' }]) {
    const out = await tools.get('upload_media').handler({ source_base64: 'AAAA', filename: 'a.mp4', ...args });
    assert.equal(JSON.parse(out.content[0].text).id, 'm1');
  }
  assert.deepEqual(calls.map((c) => c.args[0]), Array(5).fill('/v1/media/upload'));
});

test('publish_social_post tells agents a large upload id is a valid media id', () => {
  const src = require('fs').readFileSync(require.resolve('../src/tools/social'), 'utf8');
  assert.match(src, /upload_id of a social-publish large upload/);
});

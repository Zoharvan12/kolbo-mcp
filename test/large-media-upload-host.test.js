'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const KolboClient = require('../src/client');

const MB = 1024 * 1024;
const form = (bytes) => ({ getHeaders: () => ({}), getBuffer: () => ({ length: bytes }) }); // fetch is mocked: no real bytes needed
const ok = { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ success: true, media: { url: 'https://media.kolbo.ai/a.mp4' } }) };
const tooBig = { ok: false, status: 413, statusText: 'Payload Too Large', headers: { get: () => null }, json: async () => { throw new Error('html'); } };

async function urlFor(t, apiBase, route, bytes) {
  let url;
  t.mock.method(global, 'fetch', async (u) => { url = u; return ok; });
  await new KolboClient({ apiKey: 'k', apiBase }).postMultipart(route, form(bytes));
  return url;
}

test('a media file over the 100 MB proxy cap goes to the upload host', async (t) => {
  assert.equal(await urlFor(t, 'https://api.kolbo.ai/api', '/v1/media/upload', 120 * MB), 'https://upload-api.kolbo.ai/api/v1/media/upload');
  assert.equal(await urlFor(t, 'https://stagingapi.kolbo.ai/api', '/v1/media/upload', 120 * MB), 'https://upload-stagingapi.kolbo.ai/api/v1/media/upload');
  assert.equal(await urlFor(t, 'https://sapirapi.kolbo.ai/api', '/v1/media/upload', 120 * MB), 'https://upload-sapirapi.kolbo.ai/api/v1/media/upload');
});

test('small files, other routes and other hosts keep their address', async (t) => {
  assert.equal(await urlFor(t, 'https://api.kolbo.ai/api', '/v1/media/upload', 90 * MB), 'https://api.kolbo.ai/api/v1/media/upload');
  assert.equal(await urlFor(t, 'https://api.kolbo.ai/api', '/v1/generate/elements', 120 * MB), 'https://api.kolbo.ai/api/v1/generate/elements');
  for (const base of ['http://127.0.0.1:5050/api', 'https://nakedjimapi.kolbo.ai/api', 'https://api.kolbo.ai.evil.test/api']) {
    assert.equal(await urlFor(t, base, '/v1/media/upload', 120 * MB), `${base}/v1/media/upload`);
  }
});

test('a file that is too big for its route says what to do instead', async (t) => {
  t.mock.method(global, 'fetch', async () => tooBig);
  await assert.rejects(new KolboClient({ apiKey: 'k', apiBase: 'https://api.kolbo.ai/api' }).postMultipart('/v1/transcribe', form(120 * MB)),
    (e) => e.status === 413 && /upload_media/.test(e.message));
});

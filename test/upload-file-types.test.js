'use strict';
// Kolbo picks the video, audio or image handler from the type the upload declares.
// A video sent as application/octet-stream was opened as an image and called corrupted.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerMediaTools } = require('../src/tools/media');

const TYPES = {
  'clip.m4v': 'video/x-m4v', 'clip.3gp': 'video/3gpp', 'clip.wmv': 'video/x-ms-wmv', 'clip.mpg': 'video/mpeg', 'clip.mpeg': 'video/mpeg',
  'clip.flv': 'video/x-flv', 'clip.AVI': 'video/x-msvideo', 'clip.mp4': 'video/mp4', 'photo.heic': 'image/heic', 'photo.heif': 'image/heif',
  'photo.avif': 'image/avif', 'photo.bmp': 'image/bmp', 'song.mp3': 'audio/mpeg', 'notes.pdf': 'application/pdf', 'notes.md': 'text/markdown',
};

function uploader() {
  let handler;
  const sent = [];
  registerMediaTools({ tool: (name, d, s, h) => { if (name === 'upload_media') handler = h; } }, {
    postMultipart: async (route, form) => { sent.push(/Content-Type: (\S+)/.exec(form.getBuffer().toString('latin1'))[1]); return { media: { url: 'https://media.kolbo.ai/x' } }; },
  });
  return { upload: (args) => handler(args), sent };
}

test('a file from disk and the same file sent inline both declare what they are', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-types-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { upload, sent } = uploader();
  const got = { disk: {}, inline: {} };
  for (const name of Object.keys(TYPES)) {
    fs.writeFileSync(path.join(dir, name), 'x');
    await upload({ source: path.join(dir, name) });
    got.disk[name] = sent.pop();
    await upload({ source_base64: Buffer.from('x').toString('base64'), filename: name });
    got.inline[name] = sent.pop();
  }
  assert.deepEqual(got.disk, TYPES);
  assert.deepEqual(got.inline, TYPES);
});

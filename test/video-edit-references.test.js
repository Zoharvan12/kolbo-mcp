const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerGenerateTools } = require('../src/tools/generate');

for (const apps of [true, false]) {
  test(`video edit preserves source, mask, face and audio references (apps=${apps})`, async () => {
    let edit;
    const client = {
      async get() { return { state: 'completed', result: { urls: ['https://media.kolbo.ai/output.mp4'] } }; },
      async post() { return { generation_id: 'edit-refs' }; },
    };
    registerGenerateTools({ tool(name, ...args) { if (name === 'video_tools') edit = args.at(-1); } }, client, { apps, remote: true });
    const result = await edit({ operation: 'upscale', video_url: 'https://media.kolbo.ai/source.mp4',
      mask_video_url: 'https://media.kolbo.ai/mask.mp4', image_url: 'https://media.kolbo.ai/face.png',
      audio_url: 'https://media.kolbo.ai/voice.mp3' });
    assert.deepEqual(result.structuredContent.reference_videos, ['https://media.kolbo.ai/source.mp4', 'https://media.kolbo.ai/mask.mp4']);
    assert.deepEqual(result.structuredContent.reference_images, ['https://media.kolbo.ai/face.png']);
    assert.deepEqual(result.structuredContent.reference_audio, ['https://media.kolbo.ai/voice.mp3']);
  });
}

test('local edit source is uploaded once and its CDN URL reaches both API and widget', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-edit-refs-'));
  const source = path.join(dir, 'source.mp4');
  fs.writeFileSync(source, 'fixture');
  let edit, submitted, uploads = 0;
  const cdn = 'https://media.kolbo.ai/uploaded.mp4';
  try {
    registerGenerateTools({ tool(name, ...args) { if (name === 'video_tools') edit = args.at(-1); } }, {
      async get() { return { models: [] }; },
      async postMultipart() { uploads++; return { media: { url: cdn } }; },
      async post(route, body) { submitted = body; return { generation_id: 'local-edit' }; },
    }, { apps: true });
    const result = await edit({ operation: 'upscale', video_url: source });
    assert.equal(uploads, 1);
    assert.equal(submitted.video_url, cdn);
    assert.deepEqual(result.structuredContent.reference_videos, [cdn]);
    assert.ok(!JSON.stringify(result.structuredContent).includes(source));
  } finally {
    fs.unlinkSync(source);
    fs.rmdirSync(dir);
  }
});

test('lipsync card shows the face source and audio, uploading local files first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-lipsync-refs-'));
  const video = path.join(dir, 'face.mp4');
  const audio = path.join(dir, 'voice.mp3');
  fs.writeFileSync(video, 'fixture');
  fs.writeFileSync(audio, 'fixture');
  let lipsync, submitted;
  try {
    registerGenerateTools({ tool(name, ...args) { if (name === 'generate_lipsync') lipsync = args.at(-1); } }, {
      async get() { return { models: [] }; },
      async postMultipart(route, form) { return { media: { url: `https://media.kolbo.ai/${form._streams.join('').includes('voice.mp3') ? 'voice.mp3' : 'face.mp4'}` } }; },
      async post(route, body) { submitted = body; return { generation_id: 'lipsync-refs' }; },
    }, { apps: true });
    const fromVideo = await lipsync({ source: video, audio, model: 'pixverse-lipsync' });
    assert.equal(submitted.source_url, 'https://media.kolbo.ai/face.mp4');
    assert.deepEqual(fromVideo.structuredContent.reference_videos, ['https://media.kolbo.ai/face.mp4']);
    assert.deepEqual(fromVideo.structuredContent.reference_audio, ['https://media.kolbo.ai/voice.mp3']);
    assert.equal(fromVideo.structuredContent.reference_images, undefined);
    const fromImage = await lipsync({ source: 'https://media.kolbo.ai/face.png', audio: 'https://media.kolbo.ai/a.mp3', model: 'pixverse-lipsync' });
    assert.deepEqual(fromImage.structuredContent.reference_images, ['https://media.kolbo.ai/face.png']);
    assert.deepEqual(fromImage.structuredContent.reference_audio, ['https://media.kolbo.ai/a.mp3']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A local file named as a reference has to be uploaded like the source is. The API drops
// anything that is not http(s) without a word, so the paid video came back without the face.
function localFixture(names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-local-refs-'));
  const files = Object.fromEntries(names.map((name) => [name, path.join(dir, name)]));
  for (const file of Object.values(files)) fs.writeFileSync(file, 'fixture');
  const sent = { uploads: [], types: [], posts: [] };
  const client = {
    async get() { return { models: [] }; },
    async postMultipart(route, form) {
      const body = form.getBuffer().toString();
      if (route !== '/v1/media/upload') { sent.posts.push({ route, body }); return { generation_id: 'local-refs' }; }
      const name = /filename="([^"]+)"/.exec(body)[1];
      sent.uploads.push(name);
      sent.types.push(/Content-Type: (\S+)/.exec(body)[1]);
      return { media: { url: `https://media.kolbo.ai/${name}` } };
    },
    async post(route, body) { sent.posts.push({ route, body }); return { generation_id: 'local-refs' }; },
  };
  const handler = (tool, options = { apps: true }) => {
    let found;
    registerGenerateTools({ tool(name, ...args) { if (name === tool) found = args.at(-1); } }, client, options);
    return found;
  };
  return { files, sent, handler, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const cdnOf = (name) => `https://media.kolbo.ai/${name}`;

test('video-from-video uploads every local reference next to a local source, each file once', async () => {
  const fx = localFixture(['clip.mp4', 'face.png', 'voice.mp3', 'end.png', 'second.mp4', 'item.png', 'subs.srt']);
  try {
    const f = fx.files;
    const out = await fx.handler('generate_video_from_video')({
      source_video: f['clip.mp4'], prompt: 'x', model: 'any-v2v',
      reference_images: [f['face.png'], 'https://media.kolbo.ai/already.png'], reference_audios: [f['voice.mp3']],
      reference_audio_urls: [f['voice.mp3']], reference_videos: [f['clip.mp4'], f['second.mp4']],
      elements: [f['item.png']], last_frame_url: f['end.png'], srt_file_url: f['subs.srt'],
    });
    const { route, body } = fx.sent.posts[0];
    assert.equal(route, '/v1/generate/video-from-video');
    assert.doesNotMatch(typeof body === 'string' ? body : JSON.stringify(body), /kolbo-local-refs-/, 'a path on this computer must never be sent');
    assert.equal(body.video_url, cdnOf('clip.mp4'));
    assert.deepEqual(body.reference_images, [cdnOf('face.png'), 'https://media.kolbo.ai/already.png']);
    assert.deepEqual(body.reference_audios, [cdnOf('voice.mp3')]);
    assert.deepEqual(body.reference_videos, [cdnOf('clip.mp4'), cdnOf('second.mp4')]);
    assert.deepEqual([body.last_frame_url, body.srt_file_url, body.elements[0]], [cdnOf('end.png'), cdnOf('subs.srt'), cdnOf('item.png')]);
    assert.equal(fx.sent.uploads.length, 7, 'one upload per file');
    assert.deepEqual(out.structuredContent.reference_videos, [cdnOf('clip.mp4'), cdnOf('second.mp4')]);
    assert.doesNotMatch(JSON.stringify(out.structuredContent), /kolbo-local-refs-/);
  } finally { fx.done(); }
});

test('video-from-video names a reference file that is not there instead of making the video without it', async () => {
  const fx = localFixture(['clip.mp4']);
  try {
    const gone = path.join(path.dirname(fx.files['clip.mp4']), 'gone.png');
    await assert.rejects(fx.handler('generate_video_from_video')({ source_video: fx.files['clip.mp4'], prompt: 'x', model: 'any-v2v', reference_images: [gone] }), /not found or unreadable: .*gone\.png/);
    assert.deepEqual(fx.sent.posts, []);
  } finally { fx.done(); }
});

test('a source whose type the name does not tell is uploaded as a video, not as a picture', async () => {
  const fx = localFixture(['clip.m4v']);
  try {
    await fx.handler('generate_video_from_video')({ source_video: fx.files['clip.m4v'], prompt: 'x', model: 'any-v2v' });
    assert.equal(fx.sent.posts[0].body.video_url, cdnOf('clip.m4v'));
    assert.deepEqual(fx.sent.types, ['video/mp4']);
  } finally { fx.done(); }
});

test('elements uploads local keyframes, also when another reference is local', async () => {
  const fx = localFixture(['key.png', 'face.png']);
  try {
    const keyframes = [{ image_url: fx.files['key.png'], timestamp_seconds: 0 }];
    for (const reference_images of [undefined, [fx.files['face.png']]]) {
      const out = await fx.handler('generate_elements')({ prompt: 'x', model: 'flux-3-keyframes', duration: 5, keyframes, reference_images });
      const { body } = fx.sent.posts.at(-1);
      assert.ok((typeof body === 'string' ? body : JSON.stringify(body)).includes(cdnOf('key.png')));
      assert.doesNotMatch(typeof body === 'string' ? body : JSON.stringify(body), /kolbo-local-refs-/);
      assert.ok(out.structuredContent.reference_images.includes(cdnOf('key.png')), 'the card shows the uploaded keyframe');
    }
  } finally { fx.done(); }
});

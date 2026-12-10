/**
 * Several videos and voice clips per Visual DNA (2026-12-10, matching the API).
 *
 * A DNA now holds up to 10 images, 3 videos and 3 voice clips. The original single
 * `video` / `audio` args keep working; `videos` / `audio_clips` add more. The single
 * arg comes first, so for voice it stays the clip video models hear.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { registerVisualDnaTools } = require('../src/tools/visual_dna');

function harness() {
  const tools = {};
  const sent = [];
  const server = { tool: (name, _description, _schema, handler) => { tools[name] = handler; } };
  const client = {
    postMultipart: async (url, form) => { sent.push({ url, body: form.getBuffer().toString('latin1') }); return { visual_dna: { id: 'x' } }; },
    putMultipart: async (url, form) => { sent.push({ url, body: form.getBuffer().toString('latin1') }); return { visual_dna: { id: 'x' } }; },
    put: async (url, body) => { sent.push({ url, json: body }); return { visual_dna: { id: 'x' } }; },
  };
  registerVisualDnaTools(server, client, {});
  return { tools, sent };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-mcp-dna-clips-'));
const file = (name) => {
  const target = path.join(dir, name);
  fs.writeFileSync(target, Buffer.from(`fixture ${name}`));
  return target;
};
const parts = (body, field) => (body.match(new RegExp(`name="${field}"; filename="([^"]+)"`, 'g')) || [])
  .map((part) => part.replace(/.*filename="([^"]+)"/, '$1'));

test('create sends every video and voice clip, single arg first', async () => {
  const { tools, sent } = harness();
  await tools.create_visual_dna({
    name: 'nora',
    images: [file('front.png')],
    video: file('turn.mp4'),
    videos: [file('walk.mp4')],
    audio: file('voice-a.mp3'),
    audio_clips: [file('voice-b.mp3'), file('voice-c.mp3')],
  });
  assert.equal(sent.length, 1);
  assert.deepEqual(parts(sent[0].body, 'videos'), ['turn.mp4', 'walk.mp4']);
  assert.deepEqual(parts(sent[0].body, 'audio'), ['voice-a.mp3', 'voice-b.mp3', 'voice-c.mp3']);
  assert.deepEqual(parts(sent[0].body, 'images'), ['front.png']);
});

test('the old single-clip call still works unchanged', async () => {
  const { tools, sent } = harness();
  await tools.create_visual_dna({ name: 'solo', video: file('only.mp4'), audio: file('only.mp3') });
  assert.deepEqual(parts(sent[0].body, 'videos'), ['only.mp4']);
  assert.deepEqual(parts(sent[0].body, 'audio'), ['only.mp3']);
});

test('limits: 10 images, 3 videos, 3 voice clips', async () => {
  const { tools } = harness();
  const many = (count, ext) => Array.from({ length: count }, (_, i) => file(`m${i}.${ext}`));
  await assert.rejects(tools.create_visual_dna({ name: 'a', images: many(11, 'png') }), /Maximum 10 images/);
  await assert.rejects(tools.create_visual_dna({ name: 'a', video: file('v0.mp4'), videos: many(3, 'mp4') }), /Maximum 3 videos/);
  await assert.rejects(tools.create_visual_dna({ name: 'a', audio_clips: many(4, 'mp3') }), /Maximum 3 voice clips/);
  await assert.rejects(tools.update_visual_dna({ visual_dna_id: 'x', videos: many(4, 'mp4') }), /Maximum 3 videos/);
});

test('update replaces the clip sets; "" still removes them', async () => {
  const { tools, sent } = harness();
  await tools.update_visual_dna({ visual_dna_id: 'x', videos: [file('u1.mp4'), file('u2.mp4')], audio_clips: [file('u1.mp3')] });
  assert.deepEqual(parts(sent[0].body, 'videos'), ['u1.mp4', 'u2.mp4']);
  assert.deepEqual(parts(sent[0].body, 'audio'), ['u1.mp3']);

  await tools.update_visual_dna({ visual_dna_id: 'x', video: '', audio: '' });
  assert.deepEqual(sent[1].json, { remove_video: true, remove_audio: true });
});

test('docs state the new limits and that video models get the stills', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'visual_dna.js'), 'utf8');
  assert.match(src, /up to 10 images, 3 videos \(3-10s each\) and 3 voice clips \(5-30s each\)/);
  assert.match(src, /video models receive those stills automatically/);
  assert.doesNotMatch(src, /Max 4\./);
});

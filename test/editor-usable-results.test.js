'use strict';
// Video Editor tools: lengths and volumes that match what the API does, an answer before the host gives up,
// and a link the user can open.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerEditorTools } = require('../src/tools/editor');

function setup(reply, baseUrl = 'https://api.kolbo.ai/api') {
  const tools = {};
  const calls = [];
  const rec = (method) => async (url, body, options) => { calls.push({ method, url, body, options }); return reply({ method, url, body }); };
  registerEditorTools({ tool(name, description, schema, handler) { tools[name] = { description, schema, handler }; } },
    { baseUrl, get: rec('GET'), post: rec('POST'), patch: rec('PATCH') });
  return { tools, calls };
}
const parse = (r) => JSON.parse(r.content[0].text);

// ---- F130: trims come off duration_ms, and audio is quiet by default
test('create_video_editor_session explains trims, lengths and the quiet audio default', () => {
  const { tools } = setup(() => ({}));
  const clip = tools.create_video_editor_session.schema.clips.unwrap().element.shape;
  const audio = tools.create_video_editor_session.schema.audio.unwrap().element.shape;
  assert.match(clip.duration_ms.description, /leave it out/i);
  assert.match(clip.duration_ms.description, /shorter than asked/);
  assert.match(clip.trim_start_ms.description, /off the beginning/);
  assert.match(clip.trim_end_ms.description, /off the end/);
  assert.match(clip.trim_end_ms.description, /trim_start_ms 6000, trim_end_ms 9000/);
  assert.match(clip.volume.description, /default/i);
  assert.match(audio.volume.description, /0\.35/);
  assert.match(audio.volume.description, /narration/);
  assert.match(tools.create_video_editor_session.description, /duration_ms/);
});

// ---- F133: the API holds an export for a minute, as long as many hosts wait
test('a long export answers inside the host limit and says how to collect it', async () => {
  const { tools, calls } = setup(() => { throw Object.assign(new Error('Request timed out ... poll get_generation_status'), { code: 'REQUEST_TIMEOUT', status: 504 }); });
  const r = await tools.export_video_editor_session.handler({ session_id: 's1', quality: '1080p' });
  assert.ok(!r.isError);
  const { data } = parse(r);
  assert.equal(data.pending, true);
  assert.match(data.message, /same arguments/);
  assert.match(data.message, /not rendered twice/);
  assert.doesNotMatch(r.content[0].text, /get_generation_status/);
  assert.ok(calls[0].options.timeoutMs < 60000);
  // Checking a known job keeps its id in the answer.
  assert.equal(parse(await tools.export_video_editor_session.handler({ session_id: 's1', job_id: 'act-1' })).data.job_id, 'act-1');
  assert.match(tools.export_video_editor_session.description, /times out/);
});

test('an export error that is not a timeout still surfaces', async () => {
  const { tools } = setup(() => { throw Object.assign(new Error('Editor session not found (or not yours).'), { code: 'EDITOR_OPERATION_FAILED', status: 400 }); });
  await assert.rejects(tools.export_video_editor_session.handler({ session_id: 's1' }), /not found/);
});

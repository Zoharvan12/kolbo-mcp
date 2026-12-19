const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { registerGenerateTools } = require('../src/tools/generate');

delete process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
process.env.KOLBO_MCP_WAIT_MS = '50'; // read when the tools register

function transcribe(status) {
  const t = {};
  const server = { tool: (name, _d, _s, handler) => { t[name] = handler; }, _registeredTools: {} };
  const client = {
    post: async () => ({ generation_id: 'g1', session_id: 's1', project_id: 'p1' }),
    get: async () => status,
  };
  registerGenerateTools(server, client, { apps: true });
  return t.transcribe_audio({ source: 'https://x.test/a.mp3' });
}

test('a transcript that finishes in the window returns the finished card', async () => {
  const r = await transcribe({ state: 'completed', credits_used: 3, result: { text: 'hello', srt_url: 'https://x.test/a.srt', duration: 12 } });
  const sc = r.structuredContent;
  assert.equal(sc.widget, 'transcript');
  assert.equal(sc.phase, 'completed');
  assert.equal(sc.text, 'hello');
  assert.equal(sc.srt_url, 'https://x.test/a.srt');
  assert.equal(sc.credits_used, 3);
  assert.equal(sc.poll_tool, undefined);
  assert.equal(JSON.parse(r.content[0].text).text, 'hello');
});

test('a transcript that outlives the window keeps the live card', async () => {
  const sc = (await transcribe({ state: 'processing' })).structuredContent;
  assert.equal(sc.phase, 'generating');
  assert.equal(sc.generation_id, 'g1');
  assert.equal(sc.poll_tool, 'get_generation_status');
});

test('a failed transcript is an error, not a spinning card', async () => {
  await assert.rejects(transcribe({ state: 'failed', error: 'no speech' }), /no speech/);
});

const flush = () => new Promise((r) => setImmediate(r));
const harness = fs.readFileSync(require.resolve('../scripts/check-widget-render.js'), 'utf8')
  .split('// Out of credits:')[0].replace(/^#!.*\n/, '');
const { mountWidget, blocks, widgetHtml, UI } = new Function('require', harness + '\nreturn { mountWidget, blocks, widgetHtml, UI };')(require);
const mount = () => mountWidget(blocks(widgetHtml(UI.transcript)).slice(1).join('\n'));
const live = { widget: 'transcript', phase: 'generating', generation_id: 'g1', open_url: 'https://app.kolbo.ai/audio-tools?session=s1' };

test('a host that never answers gets an honest card, and a late answer still finishes it', async () => {
  const w = mount();
  let answer;
  w.status(() => new Promise((resolve) => { answer = resolve; }));
  w.deliver(live);
  w.drain(5000); await flush();
  assert.match(w.node('phase-chip').innerHTML, /Transcribing/);
  w.drain(30000); await flush();
  assert.equal(w.node('phase-chip').textContent, 'No updates here');
  assert.match(w.html('stage'), /not sending updates/);
  w.click('transcript-open');
  assert.deepEqual(w.links, [live.open_url]);
  answer({ structuredContent: { state: 'completed', text: 'late transcript' } }); await flush();
  assert.match(w.html('stage'), /late transcript/);
});

test('an answered read never shows the silent-host notice', async () => {
  const w = mount();
  w.status({ state: 'processing' });
  w.deliver(live);
  for (let i = 0; i < 4; i++) { w.drain(31000); await flush(); }
  assert.doesNotMatch(w.html('stage'), /not sending updates/);
});

test('tool input shows progress, but never over a delivered result', () => {
  const w = mount();
  w.input('transcribe_audio', { source: 'https://x.test/a.mp3' });
  assert.match(w.node('phase-chip').innerHTML, /Transcribing/);
  w.deliver({ widget: 'transcript', phase: 'completed', text: 'done text' });
  w.input('transcribe_audio', { source: 'https://x.test/a.mp3' });
  assert.match(w.html('stage'), /done text/);
});

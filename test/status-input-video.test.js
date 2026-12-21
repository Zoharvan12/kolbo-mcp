const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { registerGenerateTools } = require('../src/tools/generate');

// A local source video is uploaded by the server, so only the stored request
// knows its URL. The card must still show it.
const source = 'https://media.kolbo.ai/source.mp4';
const output = 'https://media.kolbo.ai/out.mp4';
const client = { get: async (path) => (/\/status\?include=request$/.test(path)
  ? { state: 'completed', result: { urls: [output] }, request: { reference_videos: [source] } }
  : {}) };

const harness = fs.readFileSync(require.resolve('../scripts/check-widget-render.js'), 'utf8')
  .split('// Out of credits:')[0].replace(/^#!.*\n/, '');
const { mountWidget } = new Function('require', harness + '\nreturn { mountWidget };')(require);

test('a finished video-to-video card shows the input video', async () => {
  const t = {};
  const server = { tool: (name, _d, _s, handler) => { t[name] = handler; }, _registeredTools: {} };
  registerGenerateTools(server, client, { apps: true });
  for (const wait of [false, true]) {
    const r = await t.get_generation_status({ generation_id: 'g1', wait });
    assert.deepStrictEqual(r.structuredContent.reference_videos, [source]);
    assert.strictEqual(JSON.parse(r.content[0].text).request, undefined, 'text payload is unchanged');
  }

  const w = mountWidget();
  w.status((await t.get_generation_status({ generation_id: 'g1' })).structuredContent);
  w.deliver({ widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video_from_video', generation_id: 'g1' });
  w.scrollIntoView(); w.drain(0);
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  assert.match(w.html('chips'), /<video class="k-ref-thumb[^>]*source\.mp4[^>]* autoplay loop muted playsinline/);
});

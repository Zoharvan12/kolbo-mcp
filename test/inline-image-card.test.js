const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const progress = require('../src/progress');
const { uiGenerating, pollOrTimedOut } = require('../src/tools/_shared');
const { registerGenerateTools } = require('../src/tools/generate');

delete process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;

const url = (id) => `https://media.kolbo.ai/${id}.png`;
const done = (id, extra) => ({ state: 'completed', credits_used: 3, result: { urls: [url(id)], ...extra } });
// status: one answer for every id, or a map by id
const clientFor = (status) => ({ get: async (path) => {
  const id = (path.match(/generate\/([^/]+)\/status/) || [])[1];
  if (!id) return {};
  return typeof status === 'function' ? status(id) : status;
} });
const call = (p, status) => uiGenerating({ gen: { generation_id: 'g1', session_id: 's1' }, client: clientFor(status), model: 'm', prompt: 'p', settings: {}, wait_ms: 50, ...p });
const set = { generation_ids: ['g1', 'g2', 'g3'], prompts: ['a cat', 'a dog', 'a fox'], count: 3, status_args: { generation_ids: ['g1', 'g2', 'g3'], wait: true } };

for (const [tool, kind] of [['generate_image', 'image'], ['generate_image_edit', 'image'], ['image_tools', 'image'],
  ['generate_speech', 'audio'], ['generate_sound', 'audio'], ['generate_music', 'audio'], ['cover_music', 'audio'], ['change_voice', 'audio']]) {
  test(`${tool} returns the finished card, not a polling one`, async () => {
    const sc = (await call({ tool, kind }, done)).structuredContent;
    assert.strictEqual(sc.phase, 'completed');
    assert.deepStrictEqual(sc.urls, [url('g1')]);
    assert.strictEqual(sc.poll_tool, undefined);
    assert.strictEqual(sc.tool, tool);
    assert.strictEqual(sc.credits_used, 3);
  });
}

for (const [tool, kind] of [['generate_video', 'video'], ['generate_lipsync', 'video'], ['generate_3d', '3d'], ['generate_creative_director', 'scenes']]) {
  test(`${tool} keeps the live card`, async () => {
    assert.strictEqual((await call({ tool, kind }, done)).structuredContent.phase, 'generating');
  });
}

test('music keeps its tracks and title; a warning survives the finished card', async () => {
  const r = await call({ tool: 'generate_music', kind: 'audio', warning: 'trimmed' }, (id) => done(id, { title: 'Song', tracks: [{ title: 'A' }, { title: 'B' }] }));
  assert.strictEqual(r.structuredContent.title, 'Song');
  assert.strictEqual(r.structuredContent.tracks.length, 2);
  assert.strictEqual(JSON.parse(r.content[0].text)._warning, 'trimmed');
});

test('a job that outlives the window keeps the live card', async () => {
  const sc = (await call({ tool: 'generate_music', kind: 'audio' }, { state: 'processing' })).structuredContent;
  assert.strictEqual(sc.phase, 'generating');
  assert.strictEqual(sc.poll_tool, 'get_generation_status');
});

test('completed without media stays with the status tool', async () => {
  assert.strictEqual((await call({ tool: 'x', kind: 'audio' }, { state: 'completed', result: {} })).structuredContent.phase, 'generating');
});

test('a failed job returns a failed card with the reason, not a spinning one', async () => {
  const r = await call({ tool: 'generate_image', kind: 'image' }, { state: 'failed', error: 'blocked by the provider' });
  assert.strictEqual(r.structuredContent.phase, 'failed');
  assert.strictEqual(r.structuredContent.error, 'blocked by the provider');
  assert.strictEqual(JSON.parse(r.content[0].text).state, 'failed');
});

test('a set with one job still running keeps the live card', async () => {
  const sc = (await call({ tool: 'generate_image', kind: 'image', ...set }, (id) => (id === 'g2' ? { state: 'processing' } : done(id)))).structuredContent;
  assert.strictEqual(sc.phase, 'generating');
  assert.deepStrictEqual(sc.generation_ids, set.generation_ids);
});

test('tools pass the transport window on', async () => {
  process.env.KOLBO_MCP_WAIT_MS = '50';
  try {
    const t = {};
    const server = { tool: (name, _d, _s, handler) => { t[name] = handler; }, _registeredTools: {} };
    const client = { ...clientFor({ state: 'processing' }), post: async () => ({ generation_id: 'g1', session_id: 's1' }) };
    registerGenerateTools(server, client, { apps: true });
    const t0 = Date.now();
    const r = await t.generate_sound({ prompt: 'rain' });
    assert.strictEqual(r.structuredContent.phase, 'generating');
    assert.ok(Date.now() - t0 < 3000, 'the window must bound the wait');
  } finally { delete process.env.KOLBO_MCP_WAIT_MS; }
});

test('failing status reads cannot push the wait past its window', async () => {
  const t0 = Date.now();
  const r = await pollOrTimedOut({ get: async () => { throw new TypeError('fetch failed'); } }, 'g1', { interval: 3000, timeout: 200 });
  assert.ok(r.timedOut);
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0}ms`);
});

test('a late caller abort keeps the paid job; an early one cancels it', async () => {
  for (const [abortAt, cancelled] of [[10, 1], [120, 0]]) {
    const ac = new AbortController();
    let cancels = 0;
    await progress.run({ signal: ac.signal }, async () => {
      progress.trackGeneration('g1', () => { cancels++; });
      setTimeout(() => ac.abort(), abortAt);
      await pollOrTimedOut(clientFor({ state: 'processing' }), 'g1', { interval: 1000, timeout: 5000, keepAfter: 60 }).catch(() => {});
      await new Promise((r) => setImmediate(r));
    });
    assert.strictEqual(cancels, cancelled, `abort at ${abortAt}ms`);
  }
});

// ── the card itself ─────────────────────────────────────────────────────────
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
const harness = fs.readFileSync(require.resolve('../scripts/check-widget-render.js'), 'utf8')
  .split('// Out of credits:')[0].replace(/^#!.*\n/, '');
const { mountWidget } = new Function('require', harness + '\nreturn { mountWidget };')(require);
const live = (kind) => ({ widget: 'generation', phase: 'generating', kind, tool: 'generate_video', generation_id: 'g1', open_url: 'https://app.kolbo.ai/video-tools?session=s1' });

test('a finished set renders every tile and counts the failed one', async () => {
  const sc = (await call({ tool: 'generate_image', kind: 'image', ...set }, (id) => (id === 'g2' ? { state: 'failed', error: 'nope' } : done(id)))).structuredContent;
  assert.strictEqual(sc.phase, 'completed');
  const w = mountWidget(); w.deliver(sc); w.scrollIntoView(); w.drain(0); await flush();
  assert.match(w.html('stage'), /g1\.png/); assert.match(w.html('stage'), /g3\.png/);
  assert.match(w.html('stage'), /a fox/);
  assert.match(w.node('phase-chip').innerHTML, /1 failed/);
  assert.strictEqual(w.calls.length, 0, 'a finished card must not poll');
});

test('a failed card shows the reason and does not poll', async () => {
  const w = mountWidget();
  w.deliver((await call({ tool: 'generate_speech', kind: 'audio' }, { state: 'failed', error: 'voice not found' })).structuredContent);
  w.scrollIntoView(); w.drain(0); await flush();
  assert.match(w.html('stage'), /voice not found/);
  assert.strictEqual(w.calls.length, 0);
});

for (const kind of ['video', '3d', 'scenes', 'audio', 'image']) {
  test(`${kind}: a host that never answers gets an honest card; a late answer finishes it`, async () => {
    const w = mountWidget();
    let answer;
    w.status(() => new Promise((resolve) => { answer = resolve; }));
    w.deliver(live(kind)); w.scrollIntoView(); w.drain(0); await flush();
    assert.match(w.node('phase-chip').innerHTML, /Generating/);
    w.drain(30000); await flush();
    assert.match(w.node('phase-chip').innerHTML, /No updates here/);
    assert.match(w.html('stage'), /not sending updates/);
    w.click('silent-open');
    assert.deepStrictEqual(w.links, [live(kind).open_url]);
    answer({ structuredContent: { state: 'processing' } }); await flush();
    assert.match(w.node('phase-chip').innerHTML, /Generating/, 'an answer brings the live card back');
    w.status({ state: 'completed', result: { urls: ['https://media.kolbo.ai/late.mp4'] } });
    w.drain(30000); await flush();
    assert.match(w.html('stage'), /late\.mp4/);
  });
}

test('an answered read never shows the notice', async () => {
  const w = mountWidget();
  w.status({ state: 'processing' });
  w.deliver(live('video')); w.scrollIntoView();
  for (let i = 0; i < 4; i++) { w.drain(0); await flush(); w.drain(31000); await flush(); }
  assert.doesNotMatch(w.html('stage'), /not sending updates/);
});

test('Stop on a silent host ends in the notice, not a spinner', async () => {
  const w = mountWidget();
  let fail;
  w.status(() => new Promise((_, reject) => { fail = reject; }));
  w.deliver(live('video')); w.scrollIntoView(); w.drain(0); await flush();
  w.click('stop-btn'); w.click('stop-btn'); await flush();
  assert.strictEqual(w.calls.at(-1).name, 'cancel_generation');
  fail(Object.assign(new Error('x'), { code: 'KOLBO_HOST_TIMEOUT' })); await flush();
  assert.match(w.html('stage'), /not sending updates/);
});

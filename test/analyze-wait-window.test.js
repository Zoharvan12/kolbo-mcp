'use strict';
// kolbo-api holds an analysis for 85 s before it says "processing". The connector's host gives up after 60 s.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, onFakeClock, json } = require('./support/real-server');

const PROCESSING = { success: true, status: 'processing', retry_after_seconds: 60, message: 'This video analysis is still running. Wait about a minute, then make the same call again. The repeat call is free.' };
const args = { video_url: 'https://x.test/a.mp4', prompt: 'when?' };

// The run starts on the first call and is ready after `readyAt` seconds, whether or not the caller waits.
function analyzer(readyAt) {
  let start = null;
  return (_body, _nth, call) => new Promise((resolve, reject) => {
    const first = start === null;
    if (first) start = Date.now();
    const elapsed = () => (Date.now() - start) / 1000;
    if (elapsed() >= readyAt) return resolve({ success: true, analysis: 'at 0:12', credits_used: 0 });
    if (!first) return resolve(PROCESSING);
    setTimeout(() => resolve(readyAt < 85 ? { success: true, analysis: 'at 0:12', credits_used: 3 } : PROCESSING), Math.min(readyAt, 85) * 1000);
    call.signal.addEventListener('abort', () => reject(call.signal.reason), { once: true });
  });
}
function fakeRequestTimeout(t) {
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException('timed out', 'TimeoutError')), ms);
    return c.signal;
  });
}

for (const [tool, path] of [['analyze_video', '/v1/analyze/video'], ['analyze_audio', '/v1/analyze/audio']]) {
  test(`${tool} on the connector says "still running" inside the 60 s host limit`, async (t) => {
    fakeRequestTimeout(t);
    const { call, calls } = realServer(t, { [`POST ${path}`]: analyzer(150) }, { apps: true });
    const { seconds, result } = await onFakeClock(t, () => call(tool, args));
    assert.ok(seconds <= 50, `answered after ${seconds} s`);
    const out = json(result);
    assert.equal(out.status, 'processing');
    assert.match(out.message, /same call again/);
    assert.match(out.message, /free/);
    assert.equal(calls.length, 1);
  });
}

test('the repeat call waits for the running analysis and returns it', async (t) => {
  fakeRequestTimeout(t);
  const { call } = realServer(t, { 'POST /v1/analyze/video': analyzer(80) }, { apps: true });
  await onFakeClock(t, async () => {
    assert.equal(json(await call('analyze_video', args)).status, 'processing');
    const second = json(await call('analyze_video', args));
    assert.equal(second.analysis, 'at 0:12');
  });
});

test('stdio keeps the long wait and reports progress', async (t) => {
  fakeRequestTimeout(t);
  const { call } = realServer(t, { 'POST /v1/analyze/video': analyzer(400) });
  const sent = [];
  const extra = { _meta: { progressToken: 1 }, sendNotification: async (n) => { sent.push(n.method); } };
  const { seconds, result } = await onFakeClock(t, () => call('analyze_video', args, extra));
  assert.equal(json(result).analysis, 'at 0:12');
  assert.ok(seconds >= 400);
  assert.ok(sent.length >= 3);
});

test('a real failure is still an error', async (t) => {
  const { call } = realServer(t, { 'POST /v1/analyze/video': { status: 502, body: { success: false, error: 'The analysis service could not complete this video analysis.', code: 'ANALYSIS_FAILED' } } }, { apps: true });
  await assert.rejects(call('analyze_video', args), /could not complete/);
});

test('quality is not sold as a better or dearer analysis: both values run the same one', (t) => {
  const { tool } = realServer(t, {});
  const { quality } = tool('analyze_video').inputSchema.shape;
  assert.doesNotMatch(quality.description, /2\.5x|higher accuracy|Flash/);
  assert.match(quality.description, /same analyzer/);
  for (const value of ['standard', 'hq', undefined]) assert.equal(quality.safeParse(value).success, true);
});

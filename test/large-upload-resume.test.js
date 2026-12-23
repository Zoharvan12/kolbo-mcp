'use strict';
// A big file whose parts are all stored must not be sent again because the last step went wrong.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { Writable } = require('node:stream');
const { realServer, json } = require('./support/real-server');

const started = { data: { upload_id: 'up-77', purpose: 'video-tool', retention: 'persistent', part_size: 4, part_count: 2,
  parts: [1, 2].map((n) => ({ part_number: n, url: `https://bucket.example/p${n}` })) } };
const stored = { data: { upload_id: 'up-77', status: 'uploading', missing_parts: [] } };
const finished = { data: { upload_id: 'up-77', status: 'complete', media_id: 'm1', url: 'https://media.kolbo.ai/big.mp4' } };

/** upload_media of a small local file, with a fake storage and the given API answers. */
function setup(t, routes, onPart = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-up-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'big.mp4');
  fs.writeFileSync(source, '12345678');
  let bytes = 0;
  t.mock.method(https, 'request', (_options, onResponse) => new Writable({
    write(chunk, _enc, next) { bytes += chunk.length; next(); },
    final(next) { onPart(); next(); onResponse({ statusCode: 200, resume() {}, on: (event, fn) => event === 'end' && setImmediate(fn) }); },
  }));
  // Like fetch: nothing goes out for a call that was already stopped.
  const live = (answer) => (body, nth, call) => { if (call.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' }); return answer; };
  const all = { 'POST /v1/uploads/large': started, 'GET /v1/uploads/large/up-77': stored, 'POST /v1/uploads/large/up-77/complete': finished, ...routes };
  const server = realServer(t, Object.fromEntries(Object.entries(all).map(([k, v]) => [k, typeof v === 'function' ? v : live(v)])));
  return { ...server, bytes: () => bytes, upload: (extra) => server.call('upload_media', { source, purpose: 'video-tool' }, extra) };
}

test('an error after the parts are stored names the upload and how to go on', async (t) => {
  const status = 'GET /v1/uploads/large/up-77', complete = 'POST /v1/uploads/large/up-77/complete';
  for (const [route, answer, reason] of [
    [status, { status: 502, raw: '<html>' }, /API error: 502/],
    [complete, { status: 503, body: { success: false, error: 'Storage is busy, try again' } }, /Storage is busy, try again/],
    [complete, () => { throw new TypeError('fetch failed'); }, /Could not reach Kolbo/],
    [complete, { status: 401, body: { message: 'Sign in again.', tokenExpired: true } }, /\[KOLBO_AUTH_EXPIRED\]/],
  ]) {
    const { upload, bytes } = setup(t, { [route]: answer });
    await assert.rejects(upload(), (err) => {
      assert.match(err.message, /"up-77"/);
      assert.match(err.message, /finish_large_upload/);
      assert.match(err.message, /action: "status"/);
      assert.match(err.message, reason);
      return true;
    });
    assert.equal(bytes(), 8);
  }
});

test('an upload that never started names no id', async (t) => {
  const { upload } = setup(t, { 'POST /v1/uploads/large': { status: 402, body: { success: false, error: 'Storage is full' } } });
  await assert.rejects(upload(), /^KolboApiError: Storage is full$/);
});

test('an upload the chat app stopped waiting for still finishes; one the user stopped does not', async (t) => {
  for (const [reason, completes] of [['McpError: MCP error -32001: Request timed out', 1], ['The user pressed Stop', 0]]) {
    const host = new AbortController();
    const { upload, calls } = setup(t, {}, () => host.abort(reason));
    const done = upload({ signal: host.signal });
    if (completes) assert.equal(json(await done).media_id, 'm1');
    else await assert.rejects(done);
    assert.equal(calls.filter((c) => /complete$/.test(c.path)).length, completes, reason);
  }
});

test('asking for the same upload again, while it runs or after the app gave up on it, does not send the file twice', async (t) => {
  for (const whileRunning of [true, false]) {
    const host = new AbortController();
    let second;
    const { upload, calls, bytes } = setup(t, {}, () => {
      if (host.signal.aborted) return;
      host.abort('McpError: MCP error -32001: Request timed out');
      if (whileRunning) second = upload();
    });
    await upload({ signal: host.signal }); // the app is gone: nobody sees this answer
    assert.equal(json(await (second || upload())).media_id, 'm1');
    const starts = () => calls.filter((c) => c.method === 'POST' && c.path === '/v1/uploads/large').length;
    assert.equal(starts(), 1);
    assert.equal(bytes(), 8);
    await upload(); // the answer was handed over, so this is meant as a new one
    assert.equal(starts(), 2);
    t.mock.restoreAll();
  }
});

test('an upload that failed can be started again', async (t) => {
  let refuse = true;
  const { upload } = setup(t, { 'POST /v1/uploads/large': () => (refuse ? { status: 402, body: { success: false, error: 'Storage is full' } } : started) });
  await assert.rejects(upload(), /Storage is full/);
  refuse = false;
  assert.equal(json(await upload()).media_id, 'm1');
});

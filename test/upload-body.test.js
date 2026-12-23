'use strict';
// What an upload sends, over real HTTP to 127.0.0.1, and how much memory it takes.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const FormData = require('form-data');
const KolboClient = require('../src/client');

/** Answers each upload with answer(n) -> [status, body, headers] and remembers what came in. */
async function server(t, answer, keep = true) {
  const got = [];
  const s = http.createServer((req, res) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', (c) => { bytes += c.length; if (keep) chunks.push(c); });
    req.on('end', () => {
      got.push({ headers: req.headers, bytes, body: Buffer.concat(chunks) });
      const [status, body, headers = {}] = answer(got.length);
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((done) => s.listen(0, '127.0.0.1', done));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return { got, apiBase: `http://127.0.0.1:${s.address().port}/api` };
}

test('an upload sends exactly the bytes of the form, and the same ones when it is repeated', async (t) => {
  const { got, apiBase } = await server(t, (n) => (n === 1 ? [429, { success: false, error: 'slow down' }, { 'retry-after': '0' }] : [200, { success: true }]));
  const form = new FormData();
  const file = Buffer.alloc(2.5 * 1024 * 1024, 7); // more than two chunks
  file.set([0, 255, 13, 10, 45, 45, 128]);
  form.append('file', file, { filename: 'סרט.mp4', contentType: 'video/mp4' });
  form.append('description', 'שלום --x\r\n');
  form.append('empty', '');
  form.append('none', Buffer.alloc(0), { filename: 'none.txt' });
  await new KolboClient({ apiKey: 'fake', apiBase, allowBrowserLogin: false }).postMultipart('/v1/media/upload', form);
  assert.equal(got.length, 2);
  const want = form.getBuffer();
  for (const { headers, body } of got) {
    assert.ok(body.equals(want), `${body.length} bytes arrived, ${want.length} expected`);
    assert.equal(headers['content-length'], String(want.length));
    assert.equal(headers['transfer-encoding'], undefined);
    assert.equal(headers['content-type'], form.getHeaders()['content-type']);
  }
});

test('a refused key is still seen as refused on Node versions that hide a 401 to a stream', async (t) => {
  // undici 7.19 to 7.24 (Node 24.14, 25.6): with credentials, a 401 to a streamed body is a network error.
  t.mock.method(global, 'fetch', async (url, init) => {
    if (init.body instanceof ReadableStream && init.credentials !== 'omit') throw new TypeError('fetch failed', { cause: new Error('expected non-null body source') });
    return new Response('{"success":false,"error":"Invalid API key"}', { status: 401, headers: { 'content-type': 'application/json' } });
  });
  const form = new FormData();
  form.append('file', Buffer.from('x'), { filename: 'a.png' });
  await assert.rejects(new KolboClient({ apiKey: 'fake', apiBase: 'http://127.0.0.1:9/api', allowBrowserLogin: false }).postMultipart('/v1/media/upload', form),
    (e) => e.status === 401);
});

test('uploading a large file does not fill the memory with copies of it', async (t) => {
  const size = 100 * 1024 * 1024;
  const { got, apiBase } = await server(t, () => [200, { success: true }], false);
  // The upload runs in its own process, so only its memory is counted.
  const child = `
    const KolboClient = require('./src/client'); const FormData = require('form-data');
    const form = new FormData(); form.append('file', Buffer.alloc(${size}, 7), { filename: 'a.mp4' });
    const before = process.memoryUsage().rss;
    new KolboClient({ apiKey: 'fake', apiBase: '${apiBase}', allowBrowserLogin: false }).postMultipart('/v1/media/upload', form)
      .then(() => console.log((process.resourceUsage().maxRSS * 1024 - before) / ${size}));`;
  const out = await new Promise((done, fail) => {
    const p = spawn(process.execPath, ['-e', child], { cwd: path.join(__dirname, '..') });
    let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.on('error', fail);
    p.on('exit', () => done(text));
  });
  assert.ok(got[0] && got[0].bytes > size, out);
  assert.ok(Number(out) < 1, `the upload took ${Number(out).toFixed(1)} times the size of the file on top of the file itself`);
});

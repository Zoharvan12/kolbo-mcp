'use strict';
// A submit whose answer is lost after the headers (gateway page, cut-off body, stalled body) may have
// started a paid job. The error must say so, and a stalled body must respect the time limit and Stop.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const FormData = require('form-data');
const KolboClient = require('../src/client');
const progress = require('../src/progress');

const maybe = /it may have started/;

/** A loopback API that answers every request with `reply(res)`. */
async function serve(t, reply) {
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => reply(res)); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return new KolboClient({ apiKey: 'test-key', apiBase: `http://127.0.0.1:${server.address().port}/api` });
}
const page = (status) => (res) => { res.writeHead(status, { 'Content-Type': 'text/html' }); res.end('<html>error</html>'); };
const cut = (res) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': 900 }); res.write('{"success":true,'); setTimeout(() => res.destroy(), 20); };
const stall = (res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"success":true,'); };
const form = () => { const f = new FormData(); f.append('file', Buffer.from('x'), 'a.png'); return f; };
const submits = (client) => [() => client.post('/v1/generate/video', {}), () => client.postMultipart('/v1/generate/elements', form())];

test('a gateway page or a cut-off answer to a submit warns that it may have started', async (t) => {
  for (const [reply, status] of [[page(502), 502], [page(521), 521], [cut, 200]]) {
    for (const submit of submits(await serve(t, reply))) {
      await assert.rejects(submit(), (err) => {
        assert.match(err.message, new RegExp(`^API error: ${status} `));
        assert.match(err.message, maybe);
        assert.equal(err.mayHaveStarted, true);
        assert.equal(err.status, status);
        assert.equal(err.data, null);
        return true;
      });
    }
  }
});

test('a clear refusal and a plain read do not warn', async (t) => {
  for (const submit of submits(await serve(t, page(413)))) {
    await assert.rejects(submit(), (err) => /^API error: 413/.test(err.message) && !maybe.test(err.message) && !err.mayHaveStarted);
  }
  await assert.rejects((await serve(t, page(502))).get('/v1/models'), (err) => err.message === 'API error: 502 Bad Gateway');
});

test('an answer that stalls after its headers ends at the time limit, and at Stop', { timeout: 20000 }, async (t) => {
  const client = await serve(t, stall);
  const stop = new AbortController();
  const inCall = (signal, fn) => progress.run({ signal }, fn);
  await assert.rejects(inCall(new AbortController().signal, () => client.post('/v1/generate/video', {}, { timeoutMs: 300 })),
    (err) => err.code === 'REQUEST_TIMEOUT');
  setTimeout(() => stop.abort(), 200);
  for (const submit of submits(client)) await assert.rejects(inCall(stop.signal, submit), (err) => err.code === 'REQUEST_CANCELLED');
});

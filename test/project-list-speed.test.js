'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const KolboClient = require('../src/client');
const { registerProjectTools } = require('../src/tools/projects');

// F112 / F170: covers are decoration. A slow one must not hold the project list back.
test('list_projects answers without waiting for slow cover lookups, and tries them again next time', async (t) => {
  let slow = true, lookups = 0;
  const server = http.createServer((req, res) => {
    const send = (body) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (!req.url.includes('/v1/media')) {
      return send({ projects: Array.from({ length: 12 }, (_, i) => ({ id: 'slow-' + i, name: 'P' + i, role: 'owner' })), pagination: { page: 1, limit: 50, total: 12, has_more: false } });
    }
    lookups++;
    const answer = () => send({ media: [1, 2].map((n) => ({ url: `https://media.kolbo.ai/${n}.png` })) });
    if (slow && req.url.includes('slow-3')) return setTimeout(answer, 5000).unref();
    return answer();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });

  // Both given explicitly: without them the client falls back to the real API and the stored sign-in.
  const client = new KolboClient({ apiKey: 'test-key', apiBase: `http://127.0.0.1:${server.address().port}/api` });
  let list;
  registerProjectTools({ tool(name, ...rest) { if (name === 'list_projects') list = rest.at(-1); } }, client);

  const started = Date.now();
  const first = await list({});
  assert.ok(Date.now() - started < 2500, `took ${Date.now() - started} ms`);
  assert.equal(JSON.parse(first.content[0].text).projects.length, 12);
  assert.equal(first.structuredContent.items[3].thumbnails, undefined, 'the slow one shows its letter');
  assert.equal(first.structuredContent.items[4].thumbnails.length, 2, 'the others keep their covers');
  assert.equal(lookups, 12);

  slow = false;
  const second = await list({});
  assert.equal(second.structuredContent.items[3].thumbnails.length, 2, 'a timed-out cover is not remembered as empty');
  assert.equal(lookups, 13, 'covers already found come from memory');
});

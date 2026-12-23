'use strict';
// F110: the API answers has_more:false on a full page whenever all matching sessions are of one kind,
// so the agent called the first page "all your sessions" and the card had no Next button.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerProjectTools } = require('../src/tools/projects');

// Pages like kolbo-api's listSessions: each kind is read up to page * limit rows, then merged.
function api(counts, { failProbe = false } = {}) {
  const urls = [];
  return {
    urls,
    async get(url) {
      const q = new URL(url, 'https://example.test').searchParams;
      urls.push(url);
      if (failProbe && urls.length > 1) throw new Error('timeout');
      const page = Number(q.get('page') || 1), limit = Math.min(50, Number(q.get('limit') || 20)), start = (page - 1) * limit;
      const merged = Object.entries(counts).filter(([type]) => !q.get('type') || q.get('type') === type)
        .flatMap(([type, count]) => Array.from({ length: Math.min(count, page * limit) }, (_, i) => ({ session_id: type + i, name: 'S', types: [type] })));
      const sessions = merged.slice(start, start + limit);
      return { sessions, pagination: { page, limit, returned: sessions.length, has_more: merged.length > start + limit } };
    },
  };
}
async function list(client, args) {
  let handler;
  registerProjectTools({ tool(name, ...rest) { if (name === 'list_sessions') handler = rest.at(-1); } }, client);
  const res = await handler(args);
  return { text: JSON.parse(res.content[0].text), sc: res.structuredContent };
}

test('sessions of one type are paged to the real end, in the text and on the card', async () => {
  const client = api({ image: 120 });
  const seen = [];
  for (let args = { type: 'image', limit: 50 }, pages = 1; args; pages += 1) {
    const { text, sc } = await list(client, args);
    seen.push(...text.sessions.map((s) => s.session_id));
    assert.equal(text.pagination.has_more, seen.length < 120, `page ${pages}`);
    assert.equal(!!sc.next_args, seen.length < 120, `page ${pages}`);
    assert.ok(pages < 5);
    args = sc.next_args;
  }
  assert.equal(new Set(seen).size, 120);
});

test('the filters go with the check, and a list that ends on the page edge has no next page', async () => {
  const client = api({ image: 50, music: 3 });
  const { text, sc } = await list(client, { project_id: 'p 1', type: 'image', types: ['image'], limit: 50 });
  assert.equal(text.pagination.has_more, false);
  assert.equal(sc.next_args, undefined);
  const check = new URL(client.urls[1], 'https://example.test').searchParams;
  assert.deepEqual(Object.fromEntries(check), { project_id: 'p 1', type: 'image', types: 'image', page: '51', limit: '1' });
});

test('the extra check runs only when a full page claims to be the last one', async () => {
  for (const [counts, args] of [[{ image: 7 }, {}], [{ image: 0 }, {}], [{ image: 200, music: 200 }, {}]]) {
    const client = api(counts);
    await list(client, args);
    assert.equal(client.urls.length, 1, JSON.stringify(counts));
  }
});

test('when the check fails the list still arrives, and a further page is offered rather than hidden', async () => {
  const { text, sc } = await list(api({ image: 200 }, { failProbe: true }), { type: 'image' });
  assert.equal(text.sessions.length, 20);
  assert.equal(text.pagination.has_more, true);
  assert.equal(sc.next_args.page, 2);
});

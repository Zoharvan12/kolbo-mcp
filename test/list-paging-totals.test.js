'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerProjectTools } = require('../src/tools/projects');
const { registerDocTools } = require('../src/tools/docs');
const { registerAgentTools } = require('../src/tools/agents');

const TOOLS = { list_projects: registerProjectTools, list_sessions: registerProjectTools, list_docs: registerDocTools, list_skills: registerAgentTools };

// Answers like kolbo-api: it clamps the page size and reports where the list ends.
function api(count) {
  const slice = (q, cap, fallback) => {
    const page = Number(q.get('page') || 1);
    const limit = Math.min(cap, Number(q.get('limit') || fallback));
    const all = Array.from({ length: count }, (_, i) => i);
    return { page, limit, rows: all.slice((page - 1) * limit, page * limit), has_more: page * limit < count };
  };
  return {
    async get(url) {
      const { pathname, searchParams: q } = new URL(url, 'https://example.test');
      if (pathname === '/v1/media') return { media: [] };
      if (pathname === '/v1/sessions') {
        const s = slice(q, 50, 20);
        return { sessions: s.rows.map((i) => ({ session_id: 's' + i, name: 'S' + i, types: ['image'] })), pagination: { page: s.page, limit: s.limit, returned: s.rows.length, has_more: s.has_more } };
      }
      if (pathname === '/v1/projects') {
        const s = slice(q, 200, 50);
        return { projects: s.rows.map((i) => ({ id: 'p' + i, name: 'P' + i, role: 'owner', thumbnail_url: 'x' })), pagination: { page: s.page, limit: s.limit, total: count, returned: s.rows.length, has_more: s.has_more } };
      }
      if (pathname === '/v1/docs') {
        const s = slice(q, 50, 20);
        return { docs: s.rows.map((i) => ({ id: 'd' + i, title: 'D' + i })), pagination: { page: s.page, limit: s.limit, total: count, pages: Math.ceil(count / s.limit) } };
      }
      const s = slice(q, 100, 50);
      return { agents: s.rows.map((i) => ({ id: 'a' + i, name: 'A' + i, description: 'd' })), count: s.rows.length, pagination: { page: s.page, limit: s.limit, total: count, has_more: s.has_more } };
    },
  };
}

// Follow next_args to the end, the way the card's Next button does.
async function walk(name, count, args = {}) {
  let handler;
  TOOLS[name]({ tool(tool, ...rest) { if (tool === name) handler = rest.at(-1); } }, api(count));
  const ids = [], pages = [];
  for (let next = args; next; next = pages.at(-1).next_args) {
    const sc = (await handler(next)).structuredContent;
    pages.push(sc);
    ids.push(...sc.items.map((i) => i.id));
    assert.ok(pages.length < 20, 'paging does not end');
  }
  return { ids, pages };
}

// F032
for (const [name, first] of [['list_sessions', 20], ['list_projects', 50], ['list_docs', 20], ['list_skills', 50]]) {
  test(`${name}: every row is reachable, the last full page has no Next, totals are never the page size`, async () => {
    const some = await walk(name, first * 2 + 7);
    assert.equal(new Set(some.ids).size, first * 2 + 7);
    assert.equal(some.pages.length, 3);
    // The session list has no total to give; "unknown" is null, not 20.
    for (const p of some.pages) assert.equal(p.total, name === 'list_sessions' ? null : first * 2 + 7);

    const exact = await walk(name, first);
    assert.equal(exact.pages.length, 1, 'a list that ends exactly on the page edge must not offer another page');
  });
}

test('asking for more than the server allows still pages through everything', async () => {
  const { ids, pages } = await walk('list_sessions', 120, { limit: 100 });
  assert.equal(new Set(ids).size, 120);
  assert.equal(pages[0].next_args.limit, 50, 'the next page uses the size the server really used');
  assert.equal((await walk('list_docs', 120, { limit: 100 })).ids.length, 120);
});

test('the session card title carries no count', async () => {
  const { pages } = await walk('list_sessions', 47, { type: 'image' });
  assert.equal(pages[0].title, 'Sessions — image');
});

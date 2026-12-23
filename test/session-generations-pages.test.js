'use strict';
// A long session is read in pages, and the answer says that there is more.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerProjectTools } = require('../src/tools/projects');

function list(answer) {
  const urls = [];
  let run, schema;
  registerProjectTools({ tool(name, ...args) { if (name === 'list_session_generations') { run = args.at(-1); schema = args.at(-2); } } }, {
    async get(url) { urls.push(url); return answer(new URL(url, 'https://example.test').searchParams); },
  });
  return { run, urls, schema };
}
const rows = (from, n) => Array.from({ length: n }, (_, i) => ({ id: `g${from + i}`, prompt: `p${from + i}` }));

test('list_session_generations asks for a page and says how to get the next one', async () => {
  const { run, urls, schema } = list((q) => {
    const offset = Number(q.get('offset')), n = Math.min(Number(q.get('limit')), 250 - offset);
    return { session: { name: 'Long' }, generations: rows(offset, n), total: 250, offset, has_more: offset + n < 250 };
  });
  assert.ok(schema.limit.isOptional() && schema.offset.isOptional());
  const first = await run({ session_id: 's1', type: 'image' });
  assert.equal(urls[0], '/v1/sessions/s1/generations?type=image&limit=100&offset=0');
  const text = JSON.parse(first.content[0].text);
  assert.deepEqual([text.generations.length, text.total, text.has_more], [100, 250, true]);
  assert.match(text._hint, /offset=100/);
  // Moving a page out shifts the rest down: offset=100 would then skip 100 of them.
  // Hosts that show the card give the agent only structuredContent, so it is said there too.
  for (const hint of [text._hint, first.structuredContent._hint]) {
    assert.match(hint, /Read every page before you move or split any.*After a move, start again at offset=0/);
  }
  assert.match(schema.offset.description, /read every page before moving or splitting any; after a move, start again at 0/);
  assert.deepEqual([first.structuredContent.total, first.structuredContent.has_more], [250, true]);

  // The card's "more" button sends next_args back as they are.
  assert.equal(first.structuredContent.page_tool, 'list_session_generations');
  const second = await run(first.structuredContent.next_args);
  assert.equal(second.structuredContent.items[0].id, 'g100');
  const last = await run(second.structuredContent.next_args);
  assert.equal(last.structuredContent.items.length, 50);
  assert.equal('next_args' in last.structuredContent, false);
  assert.equal('_hint' in last.structuredContent, false);
  assert.doesNotMatch(JSON.parse(last.content[0].text)._hint, /Only a part/);
});

test('a server that does not page yet still gives the whole session', async () => {
  const result = await list(() => ({ session: { name: 'Long' }, generations: rows(0, 250) })).run({ session_id: 's1' });
  const text = JSON.parse(result.content[0].text);
  assert.equal(text.generations.length, 250);
  assert.equal('has_more' in text, false);
  assert.equal(result.structuredContent.total, 250);
  assert.equal('next_args' in result.structuredContent, false);
});

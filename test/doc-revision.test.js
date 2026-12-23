'use strict';
// An AI Doc the user edited after the agent read it is not replaced without a word.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerDocTools } = require('../src/tools/docs');

function updateDoc() {
  const sent = [];
  let run, schema;
  registerDocTools({ tool(name, ...args) { if (name === 'update_doc') { run = args.at(-1); schema = args.at(-2); } } }, {
    async put(url, body) { sent.push(body); return { doc: { id: 'd1', revision: 8 } }; },
  });
  return { run, schema, sent };
}

test('update_doc sends the revision it read, so the server can refuse to replace newer text', async () => {
  const { run, schema, sent } = updateDoc();
  assert.ok(schema.base_revision.isOptional());
  await run({ doc_id: 'd1', content: '<p>a</p>', base_revision: 0 });
  await run({ doc_id: 'd1', content: '<p>b</p>', base_revision: 7 });
  assert.deepEqual(sent.map((b) => b.base_revision), [0, 7]);
  assert.match(sent[0].mutation_id, /^mcp-[0-9a-f-]{36}$/);
  assert.notEqual(sent[0].mutation_id, sent[1].mutation_id);
});

test('without a revision, or for a new title only, update_doc sends what it always sent', async () => {
  const { run, sent } = updateDoc();
  await run({ doc_id: 'd1', content: '<p>a</p>' });
  await run({ doc_id: 'd1', title: 'New', base_revision: 7 });
  assert.deepEqual(sent, [{ content: '<p>a</p>' }, { title: 'New' }]);
});

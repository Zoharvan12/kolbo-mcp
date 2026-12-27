'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerReviewTools } = require('../src/tools/review');

test('album notes: read and write go to the album, not to a file', async () => {
  const tools = {}; const calls = [];
  const answer = { success: true, comments: [{ id: 'n1', body: '', voice_memo: { transcript: 'warmer' }, sub_album_id: 's1' }] };
  const client = {
    get: async (url) => { calls.push(['GET', url]); return answer; },
    post: async (url, body) => { calls.push(['POST', url, body]); return { success: true, comment: { id: 'n2' } }; },
  };
  registerReviewTools({ tool: (name, _d, _s, run) => { tools[name] = run; } }, client);
  const read = await tools.list_review_album_comments({ collection_id: 'a/1' });
  assert.deepEqual(JSON.parse(read.content[0].text), answer);
  await tools.create_review_album_comment({ collection_id: 'a1', body: 'good round' });
  assert.deepEqual(calls, [
    ['GET', '/v1/review/collections/a%2F1/comments'],
    ['POST', '/v1/review/collections/a1/comments', { body: 'good round' }],
  ]);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { postUntilReady } = require('../src/tools/analyze');

test('analyze repeats the same call while the server says processing', async () => {
  const bodies = [];
  const answers = [
    { success: true, status: 'processing', retry_after_seconds: 60 },
    { success: true, status: 'processing', retry_after_seconds: 60 },
    { success: true, analysis: 'done', credits_used: 0 },
  ];
  const client = { post: async (path, body) => { bodies.push([path, body]); return answers.shift(); } };
  const slept = [];
  const result = await postUntilReady(client, '/v1/analyze/video', { youtube_url: 'u', prompt: 'p' }, { sleep: async (ms) => { slept.push(ms); } });
  assert.equal(result.analysis, 'done');
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every(([path, body]) => path === '/v1/analyze/video' && body.prompt === 'p'));
  assert.deepEqual(slept, [60000, 60000]);
});

test('analyze returns the processing answer after the deadline instead of looping', async () => {
  let t = 0;
  const client = { post: async () => ({ success: true, status: 'processing', retry_after_seconds: 60, message: 'still running' }) };
  const result = await postUntilReady(client, '/x', {}, { sleep: async (ms) => { t += ms; }, now: () => t });
  assert.equal(result.status, 'processing');
  assert.ok(t <= 13 * 60 * 1000);
});

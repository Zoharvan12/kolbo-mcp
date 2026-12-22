'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, onFakeClock } = require('./support/real-server');

const id = '6af000000000000000000001';
for (const [name, path, done] of [
  ['get_generation_status', `/v1/generate/${id}/status`, { success: true, state: 'completed', result: { urls: ['https://media.kolbo.ai/a.png'] } }],
  ['get_creative_director_status', `/v1/generate/creative-director/${id}/status`, { success: true, generation_id: id, state: 'completed', scenes: [] }],
]) {
  test(`${name} wait=true tells a finished job within seconds`, async (t) => {
    const { call } = realServer(t, { [`GET ${path}`]: (_body, n) => (n === 1 ? { success: true, generation_id: id, state: 'processing', scenes: [] } : done) });
    const { seconds, result } = await onFakeClock(t, () => call(name, { generation_id: id, wait: true }));
    assert.match(result.content[0].text, /completed/);
    assert.ok(seconds < 7, `ready after the first check, told after ${seconds} seconds`);
  });
}

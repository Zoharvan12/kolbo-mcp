'use strict';
// A trim that failed or was cancelled ends the call at once and says why.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerGenerateTools } = require('../src/tools/generate');

test('a failed or cancelled trim ends at once and says why, without naming a provider', async () => {
  for (const [status, error, said] of [
    ['failed', 'The source video has no picture.', /no picture/],
    ['failed', 'fal.ai returned 500', /^The trim failed and Kolbo gave no reason\.$/],
    ['cancelled', 'Job cancelled by user', /cancelled/],
  ]) {
    let run, reads = 0;
    registerGenerateTools({ tool(name, ...args) { if (name === 'trim_video') run = args.at(-1); } }, {
      async get() { reads++; return { status, error }; },
    });
    const answer = await run({ job_id: 'j1' });
    const result = JSON.parse(answer.content[0].text);
    assert.equal(answer.isError, true);
    assert.equal(result.status, status);
    assert.match(result.error, said);
    assert.equal('_hint' in result, false);
    assert.equal(reads, 1);
  }
});

'use strict';
// A trim that outlives one call is picked up later, and a failed one says why.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerGenerateTools } = require('../src/tools/generate');

function trim(answers) {
  const calls = [];
  let run, schema;
  registerGenerateTools({ tool(name, ...args) { if (name === 'trim_video') { run = args.at(-1); schema = args.at(-2); } } }, {
    async post(url, body) { calls.push(['POST', url, body]); return { jobId: 'j1', status: 'processing' }; },
    async get(url) { calls.push(['GET', url]); return answers.length > 1 ? answers.shift() : answers[0]; },
  });
  return { calls, schema, run: async (args) => JSON.parse((await run(args)).content[0].text) };
}

test('a long trim answers with its job id, and that id alone gets the clip', async () => {
  process.env.KOLBO_MCP_WAIT_MS = '1';
  try {
    const slow = trim([{ status: 'processing' }]);
    const first = await slow.run({ video_url: 'https://media.kolbo.ai/a.mp4', start_time: 0, end_time: 5 });
    assert.deepEqual([first.job_id, first.status, first.video_url], ['j1', 'processing', null]);
    assert.match(first.next_step, /Call trim_video again with only this job_id/);
  } finally { delete process.env.KOLBO_MCP_WAIT_MS; }

  const later = trim([{ status: 'completed', url: 'https://media.kolbo.ai/cut.mp4' }]);
  assert.deepEqual(await later.run({ job_id: 'j1' }), { job_id: 'j1', status: 'completed', video_url: 'https://media.kolbo.ai/cut.mp4' });
  assert.deepEqual(later.calls, [['GET', '/v1/video/trim/j1']]); // nothing is trimmed again
});

test('a failed or cancelled trim ends at once and says why, without naming a provider', async () => {
  for (const [status, error, said] of [
    ['failed', 'The source video has no picture.', /no picture/],
    ['failed', 'fal.ai returned 500', /^The video could not be trimmed\. Try again\.$/],
    ['cancelled', 'Job cancelled by user', /cancelled/],
  ]) {
    const result = await trim([{ status, error }]).run({ job_id: 'j1' });
    assert.equal(result.status, status);
    assert.match(result.error, said);
    assert.equal('next_step' in result, false);
  }
});

test('a new trim still needs its video and times', async () => {
  const { run, calls, schema } = trim([{ status: 'completed' }]);
  assert.ok(schema.job_id.isOptional());
  await assert.rejects(run({ video_url: 'https://media.kolbo.ai/a.mp4', end_time: 5 }), /Pass video_url, start_time and end_time/);
  assert.equal(calls.length, 0);
});

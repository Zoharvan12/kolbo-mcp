'use strict';
// One bad prompt of a set never hides the finished, paid ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerGenerateTools } = require('../src/tools/generate');

// `jobs` maps a prompt to its status answer, or to an Error the submit or the status read throws.
function generateImage(jobs, options) {
  let run;
  registerGenerateTools({ tool(name, ...args) { if (name === 'generate_image') run = args.at(-1); } }, {
    apiBase: 'https://example.test',
    async post(url, body) {
      const job = jobs[body.prompt];
      if (job.submit) throw job.submit;
      return { generation_id: `id-${body.prompt}`, session_id: 's1' };
    },
    async get(url) {
      const id = /\/v1\/generate\/id-(.+)\/status/.exec(url);
      if (!id) return {};
      if (jobs[id[1]].read) throw jobs[id[1]].read;
      return jobs[id[1]];
    },
  }, options);
  return run({ prompts: Object.keys(jobs) });
}
const done = (n) => ({ state: 'completed', credits_used: 5, result: { urls: [`https://media.kolbo.ai/${n}.png`], model: 'm' } });

test('a batch keeps the finished images and names the one that failed', async () => {
  const result = await generateImage({
    cat: done('cat'),
    dog: { state: 'failed', error: 'The prompt was refused.' },
    owl: { read: Object.assign(new Error('Forbidden'), { status: 403 }) },
  });
  assert.ok(!result.isError);
  const text = JSON.parse(result.content[0].text);
  assert.deepEqual(text.generations.map((g) => [g.generation_id, g.status]), [['id-cat', 'completed'], ['id-dog', 'failed'], ['id-owl', 'processing']]);
  assert.equal(text.generations[1].error, 'The prompt was refused.');
  // Kobi reads structuredContent instead of the text.
  const [cat, dog, owl] = result.structuredContent.items;
  assert.equal(cat.url, 'https://media.kolbo.ai/cat.png');
  assert.deepEqual([dog.state, dog.title, dog.error], ['failed', 'dog', 'The prompt was refused.']);
  // A job whose status could not be read may be finished and paid: never reported as failed.
  assert.equal(owl.state, 'processing');
  assert.match(owl.note, /do not generate it again/);
  assert.match(result.structuredContent._hint, /1 of 3 failed\. The others are kept and paid/);
});

test('a batch where every image failed is still an error', async () => {
  await assert.rejects(generateImage({ cat: { state: 'failed', error: 'No' }, dog: { state: 'failed', error: 'No' } }), /Generation failed: No/);
});

test('a batch where all succeeded says nothing about failures', async () => {
  const result = await generateImage({ cat: done('cat'), dog: done('dog') });
  assert.equal('_hint' in result.structuredContent, false);
  assert.deepEqual(result.structuredContent.items.map((i) => i.state), ['completed', 'completed']);
});

test('prompts refused at the start are named where the model reads, with and without a card', async () => {
  const jobs = { cat: done('cat'), dog: { submit: new Error('Not enough credits [INSUFFICIENT_CREDITS]') } };
  for (const options of [{}, { apps: true }]) {
    const result = await generateImage(jobs, options);
    assert.deepEqual(result.structuredContent.failed_submissions, [{ prompt: 'dog', error: 'Not enough credits [INSUFFICIENT_CREDITS]' }]);
    assert.deepEqual(JSON.parse(result.content[0].text).failed_submissions, result.structuredContent.failed_submissions);
  }
});

'use strict';
// A dollar-billed key answers from src/usd.js. On a host with cards the card reads
// structuredContent, and the host hands the model structuredContent INSTEAD of the
// text, so every answer needs both the card shape and every field of the text.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const usd = require('../src/usd');

const harness = fs.readFileSync(require.resolve('../scripts/check-widget-render.js'), 'utf8')
  .split('// Out of credits:')[0].replace(/^#!.*\n/, '');
const { mountWidget } = new Function('require', harness + '\nreturn { mountWidget };')(require);
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

const client = { apiKey: 'kolbo_live_test', baseUrl: 'https://api.test/api' };
const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const URL1 = 'https://media.kolbo.ai/developer-console/o/output.png';
const image = { id: 'z-image/turbo', name: 'Z Image Turbo', quoteSupported: true, types: ['text_to_img'], pricing: { unit: 'image', tiers: [{ usdPerUnit: 0.01 }] },
  quoteCapabilities: { operation: 'text_to_image', resolutions: ['1K'], aspectRatios: ['1:1'], qualities: [] } };
const video = { id: 'seedance/v2', name: 'Seedance 2', quoteSupported: true, types: ['text_to_video'], pricing: { unit: 'second', tiers: [{ usdPerUnit: 0.1 }] },
  quoteCapabilities: { durations: [5], resolutions: ['720p'], aspectRatios: ['16:9'] } };
const job = (over) => ({ id: ID, status: 'completed', model: image.id, amountMicroUsd: 10000, chargedMicroUsd: 10000, ...over });
const finished = job({ result: { url: URL1, expiresAt: '2027-01-01T00:00:00.000Z' } });
const args = { prompt: 'an apple', model: image.id };

function api(jobs = {}) {
  usd._reset();
  global.fetch = async (url, init = {}) => {
    const path = url.replace(`${client.baseUrl}/developer-console`, '').split('?')[0];
    const body = {
      'GET /account': () => ({ account: { id: 'user:abc' }, balance: { availableMicroUsd: 5e6, reservedMicroUsd: 0, activeJobs: 0, maxConcurrent: 20 }, generationEnabled: true }),
      'GET /catalog': () => ({ models: [image, video], nextPage: null }),
      'POST /quotes': () => ({ id: 'q1', account: 'user:abc', request: JSON.parse(init.body), amountMicroUsd: 10000, generationEnabled: true, expiresAt: new Date(Date.now() + 600000).toISOString() }),
      'POST /jobs': () => ({ id: ID, status: 'queued' }),
      ...Object.fromEntries(Object.entries(jobs).map(([id, value]) => [`GET /jobs/${id}`, () => value])),
    }[`${init.method} ${path}`];
    return { ok: !!body, status: body ? 200 : 404, json: async () => (body ? body() : { error: { code: 'JOB_NOT_FOUND' } }) };
  };
}
// The model must not lose anything the text says.
function carriesTheText(result) {
  const sc = result.structuredContent;
  assert.ok(sc, 'no structuredContent: the card has nothing to show');
  for (const [key, value] of Object.entries(JSON.parse(result.content[0].text))) assert.deepStrictEqual(sc[key], value, `${key} is missing from structuredContent`);
  assert.ok(!('credits' in sc) && !('credits_used' in sc), 'dollars must never sit in a credits field');
  return sc;
}
async function render(sc) {
  const w = mountWidget();
  w.input('generate_image', args);
  w.deliver(sc); w.scrollIntoView(); w.drain(0); await flush();
  return w;
}

test('a quote shows the price and says nothing was charged', async () => {
  api();
  const sc = carriesTheText(await usd.call('generate_image', args, client));
  assert.strictEqual(sc.state, 'quoted');
  assert.match(sc._next, /call generate_image again/);
  const w = await render(sc);
  assert.match(w.html('stage'), /\$0\.0100/);
  assert.match(w.html('stage'), /Nothing was charged/);
  assert.doesNotMatch(w.html('phase-chip'), /Preparing|Generating|Failed/);
  assert.strictEqual(w.calls.length, 0, 'a quote is not a job: nothing to poll');
});

test('a finished paid picture is on the card, with the model by its clean name', async () => {
  api({ [ID]: finished });
  await usd.call('generate_image', args, client);
  const sc = carriesTheText(await usd.call('generate_image', args, client));
  assert.strictEqual(sc.charged_usd, '$0.0100');
  const w = await render(sc);
  assert.ok(w.html('stage').includes(URL1), 'the paid picture is not shown');
  assert.match(w.html('chips'), /Z Image Turbo/);
  assert.doesNotMatch(w.html('chips'), /z-image\/turbo/);
  assert.match(w.html('prompt'), /an apple/);
  assert.strictEqual(w.calls.length, 0);
});

test('a running job keeps a live card that finishes by itself', async () => {
  api({ [ID]: job({ status: 'running', chargedMicroUsd: 0 }) });
  const sc = carriesTheText(await usd.call('get_generation_status', { generation_id: ID }, client));
  assert.strictEqual(sc.phase, 'generating');
  const w = mountWidget();
  api({ [ID]: finished });
  w.status(() => usd.call(w.calls.at(-1).name, w.calls.at(-1).args, client));
  w.deliver(sc);
  assert.match(w.html('phase-chip'), /Generating/);
  w.scrollIntoView(); w.drain(0); await flush(); await flush();
  assert.deepStrictEqual(w.calls[0], { name: 'get_generation_status', args: { generation_id: ID, wait: false } });
  assert.ok(w.html('stage').includes(URL1));
});

test('a failed job says why and offers no picture', async () => {
  api({ [ID]: job({ status: 'failed', chargedMicroUsd: 0, failure: { code: 'EXECUTION_CONTENT_REJECTED', message: 'The prompt was rejected by the content checks.' } }) });
  const w = await render(carriesTheText(await usd.call('get_generation_status', { generation_id: ID }, client)));
  assert.match(w.html('stage'), /rejected by the content checks/);
  assert.match(w.html('phase-chip'), /Failed/);
});

test('a finished job whose link expired says so instead of failing', async () => {
  api({ [ID]: job() });
  const w = await render(carriesTheText(await usd.call('get_generation_status', { generation_id: ID }, client)));
  assert.match(w.html('stage'), /link has expired/);
  assert.doesNotMatch(w.html('actions') + w.html('phase-chip'), /Try Again|Failed/, 'a retry would pay twice');
});

test('several jobs show one grid', async () => {
  api({ [ID]: finished, [ID2]: job({ id: ID2, status: 'failed', chargedMicroUsd: 0, failure: { code: 'GENERATION_FAILED', message: 'Generation failed.' } }) });
  const w = await render(carriesTheText(await usd.call('get_generation_status', { generation_ids: [ID, ID2] }, client)));
  assert.ok(w.html('stage').includes(URL1));
  assert.match(w.html('stage'), /failed/);
});

test('a video job is a video card', async () => {
  const clip = 'https://media.kolbo.ai/developer-console/o/output.mp4';
  api({ [ID]: job({ model: video.id, result: { url: clip, expiresAt: '2027-01-01T00:00:00.000Z' } }) });
  const sc = carriesTheText(await usd.call('get_generation_status', { generation_id: ID }, client));
  assert.strictEqual(sc.kind, 'video');
  assert.match((await render(sc)).html('stage'), /<video/);
});

test('the balance carries dollars under their own names', async () => {
  api();
  const sc = carriesTheText(await usd.call('check_credits', {}, client));
  assert.strictEqual(sc.widget, 'credits');
  assert.strictEqual(sc.available_usd, '$5.00');
});

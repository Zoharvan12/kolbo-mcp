'use strict';
// A transcription Kolbo refuses, or whose status it refuses to give, must say so.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, flush } = require('./card-host');
const { insufficientCreditsResult } = require('../src/tools/_shared');

const refusal = () => Object.assign(new Error('Insufficient credits for transcription. Your balance is 1, minimum required: 2. [INSUFFICIENT_CREDITS]'), { code: 'INSUFFICIENT_CREDITS', data: { balance: 1, required: 2 } });
const text = (w, id) => w.html(id).replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('running out of credits is said on the transcript card, with one way out', async () => {
  const result = await insufficientCreditsResult({ get: async () => ({ credits: { total: 1 }, plans: [], credit_packs: [{ name: '1,000 credits', credits: 1000, price: 10, currency: 'usd' }] }) }, refusal());
  const w = mount('transcript');
  w.input('transcribe_audio', { source: 'https://example.com/a.mp3' });
  w.window.__onResult(result);
  w.scrollIntoView(); w.drain(60000); await flush();
  assert.equal(w.node('phase-chip').textContent, 'Out of credits');
  assert.doesNotMatch(w.html('stage'), /k-skel/, 'the loader is still there');
  assert.match(text(w, 'stage'), /Your balance is 1, minimum required: 2\. Nothing was transcribed or charged\./);
  assert.doesNotMatch(text(w, 'stage'), /INSUFFICIENT/);
  assert.doesNotMatch(w.html('actions'), /Check status|Copy/);
  w.click('credits-btn');
  assert.deepEqual(w.links, [result.structuredContent.pack_url]);
  assert.equal(w.calls.length, 0);
});

const reply = (structuredContent) => Promise.resolve({ structuredContent });
const live = { widget: 'transcript', phase: 'generating', generation_id: 'g1' };
async function run(status, rounds) {
  const w = mount('transcript');
  w.status(status);
  w.deliver(live);
  w.scrollIntoView();
  for (let i = 0; i < rounds; i++) { w.drain(40000); await flush(); }
  return w;
}

test('a status check that keeps being refused stops after three and says why', async () => {
  for (const [http_status, error, shown] of [[404, 'Generation not found', /Generation not found\./], [401, 'Please sign in again [KOLBO_AUTH_EXPIRED]', /Please sign in again\.$/], [403, 'Access denied', /Access denied\./]]) {
    const w = await run({ state: 'unknown', http_status, error }, 8);
    assert.equal(w.node('phase-chip').textContent, 'Tracking paused', String(http_status));
    assert.match(text(w, 'stage'), shown);
    assert.equal(w.calls.length, 3);
  }
});

test('Check status starts again, and a server error is waited out', async () => {
  let refused = true;
  const w = await run(() => reply(refused ? { state: 'unknown', http_status: 401, error: 'Please sign in again' } : { state: 'completed', result: { text: 'Hello' } }), 4);
  refused = false;
  w.click('transcript-status');
  w.drain(40000); await flush();
  assert.match(w.html('stage'), /Hello/);

  let n = 0;
  const slow = await run(() => reply(++n <= 8 ? { state: 'unknown', http_status: 500, error: 'Internal error' } : { state: 'completed', result: { text: 'Hello' } }), 12);
  assert.match(slow.html('stage'), /Hello/);
});

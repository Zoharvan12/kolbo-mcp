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

'use strict';
// Internal codes at the end of an error are for the assistant, not for the person reading the card.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./card-host');

const shown = (w) => w.html('stage').replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
function say(result) { const w = mount('transcript'); w.window.__onResult(result); return shown(w); }
const refused = (text) => ({ isError: true, content: [{ type: 'text', text }] });

test('R39: a refused, failed or timed out transcription shows its reason without the code', () => {
  assert.equal(say(refused('The file is too big. [FILE_TOO_LARGE]')), 'The file is too big.');
  assert.equal(say({ structuredContent: { widget: 'transcript', phase: 'failed', error: 'Could not read the audio [FILE_BAD]' } }), 'Could not read the audio');
  assert.equal(say(refused('The request timed out. [KOLBO_TIMEOUT]')), 'The request timed out.');
});

test('R39: without a reason there is still a sentence, and other brackets stay', () => {
  assert.equal(say(refused('')), 'Transcription failed');
  assert.equal(say({ structuredContent: { widget: 'transcript', phase: 'failed' } }), 'Transcription failed');
  assert.equal(say(refused('No speech in [intro].')), 'No speech in [intro].');
  assert.ok(say(refused('x'.repeat(900))).length <= 300);
});

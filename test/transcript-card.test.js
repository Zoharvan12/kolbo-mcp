'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./card-host');

test('F070: an audio file the card may not load takes its player away', () => {
  const w = mount('transcript');
  const audio = { on: {}, addEventListener(type, f) { audio.on[type] = f; } };
  w.node('player').querySelector = (sel) => (sel === 'audio' ? audio : null);
  w.deliver({ widget: 'transcript', phase: 'completed', text: 'Hi', audio_url: 'https://example.com/podcast.mp3' });
  assert.match(w.html('player'), /<audio src="https:\/\/example.com\/podcast.mp3"/);
  assert.ok(audio.on.error, 'nothing listens for a player that cannot load');
  audio.on.error();
  assert.equal(w.html('player'), '', 'a dead play button is still on the card');
  assert.match(w.html('stage'), /Hi/, 'the transcript stays');
});

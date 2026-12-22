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

test('F172: a transcript card off screen does not check its status', async () => {
  const live = { widget: 'transcript', phase: 'generating', generation_id: 'g1' };
  const off = mount('transcript');
  off.status({ state: 'processing' });
  off.deliver(live); off.deliver(live); // hosts send a result again when the chat is opened
  off.drain(5000);
  assert.equal(off.calls.length, 0, 'it checked before anyone could see it');
  off.scrollIntoView();
  assert.equal(off.calls.length, 0, 'the first check still comes 5 s later');
  off.drain(5000);
  assert.ok(off.calls.length >= 1, 'on screen it must check');
  // A finished card that then scrolls into view has nothing to check.
  const done = mount('transcript');
  done.deliver(live);
  done.deliver({ widget: 'transcript', phase: 'completed', text: 'Hi' });
  done.scrollIntoView(); done.drain(5000);
  assert.equal(done.calls.length, 0);
  // A host whose observer never reports must not strand the card.
  const blind = mount('transcript');
  blind.status({ state: 'processing' });
  blind.deliver(live);
  blind.drain(8000);
  assert.ok(blind.calls.length >= 1);
});

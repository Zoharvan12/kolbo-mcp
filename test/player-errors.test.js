'use strict';
// A file that does not play: the note must be true for a missing file as well as for a format the
// browser cannot decode (both report the same error), and a dead sound must not stay silent.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');

const MASTER = 'https://media.kolbo.ai/master.mp4', COPY = 'https://media.kolbo.ai/copy.mp4';
const fire = (node, type) => (node.listeners[type] || []).forEach((f) => f({ type, target: node }));

function player(attrs) {
  const card = mountCard(mediaGridWidgetHtml());
  const box = card.document.createElement('div'), v = card.document.createElement(attrs.tag || 'video');
  Object.entries(attrs).forEach(([k, val]) => { if (k !== 'tag') v.setAttribute(k, val); });
  card.$('#stage').appendChild(box).appendChild(v);
  return { card, box, v };
}
const downloaded = (card) => card.did('openLink').map((u) => new URL(u).searchParams.get('url'));

test('F022: a video that cannot load is not blamed on its format alone', () => {
  const { card, box, v } = player({ src: MASTER });
  card.context.guardPlayback(v);
  v.error = { code: 4 };
  fire(v, 'error');
  const note = box.querySelector('.k-vnote').textContent;
  assert.match(note, /could not be played here/);
  assert.match(note, /may not support its format, or the file is no longer available/);
  assert.doesNotMatch(note, /HEVC/);
});

test('sound over a black picture still gets the format explanation', () => {
  const { card, box, v } = player({ src: MASTER });
  card.context.guardPlayback(v);
  Object.assign(v, { currentTime: 2, readyState: 4, videoWidth: 0 });
  fire(v, 'timeupdate');
  assert.match(box.querySelector('.k-vnote').textContent, /HEVC, 10\/12-bit/);
});

test('F022: a sound that cannot load says so, and Play tries again', () => {
  const { card, box, v: a } = player({ tag: 'audio', controls: '', src: 'https://media.kolbo.ai/gone.mp3' });
  card.context.wireAudioSkin(a);
  const time = box.querySelector('.k-wave-time');
  assert.equal(time.textContent, '0:00');
  let loads = 0;
  Object.assign(a, { paused: true, currentTime: 0, error: { code: 4 }, load() { loads++; a.error = null; } });
  fire(a, 'error');
  assert.equal(time.textContent, 'Could not load this audio');
  card.click(box.querySelector('.k-wave-play'));
  assert.equal(loads, 1, 'the browser does not fetch a failed file again by itself');
  assert.equal(time.textContent, '0:00');
});

test('LEFT-F005: Download under a player that failed gives the original, not the preview copy', () => {
  const { card, box, v } = player({ src: COPY, 'data-master': MASTER });
  card.context.guardPlayback(v);
  v.error = { code: 3 }; v.currentSrc = COPY;
  fire(v, 'error');
  card.click(box.querySelector('button'));
  assert.deepEqual(downloaded(card), [MASTER]);
});

test('LEFT-F005: the same in the full view, for the video that is open now', () => {
  const card = mountCard(mediaGridWidgetHtml());
  const list = [{ url: COPY, kind: 'video', cap: 'A', dl: MASTER }, { url: 'https://media.kolbo.ai/b.mp4', kind: 'video', cap: 'B', dl: '' }];
  card.context.openPeek(COPY, 'video', 'A', { list });
  const vid = card.$('#peek-video');
  const fail = () => { vid.error = { code: 4 }; fire(vid, 'error'); card.click(card.$('#peek-stage').querySelector('.k-vnote').querySelector('button')); };
  fail();
  card.context.stepPeek(1);
  fail();
  assert.deepEqual(downloaded(card), [MASTER, 'https://media.kolbo.ai/b.mp4']);
});

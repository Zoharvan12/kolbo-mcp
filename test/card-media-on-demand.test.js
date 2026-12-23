'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');

const card = () => mountCard(widgetHtml(UI.generation));
const done = (o) => ({ structuredContent: { widget: 'generation', phase: 'completed', kind: 'image', tool: 'generate_image', generation_id: 'g', ...o } });

test('a finished picture is fetched when its card comes near the screen, not before', () => {
  const c = card();
  c.deliver(done({ urls: ['https://media.kolbo.ai/a.png'] }));
  assert.equal(c.$('#main-img').getAttribute('loading'), 'lazy');
  // The browser reads attributes in order: an address first would start the download.
  assert.match(c.$('#stage').innerHTML, /<img id="main-img" loading="lazy" decoding="async" src=/);
  const scenes = card();
  scenes.deliver(done({ kind: 'scenes', tool: 'generate_creative_director', scenes: [{ scene_number: 1, image_urls: ['https://media.kolbo.ai/s.png'] }] }));
  assert.match(scenes.$('#stage').innerHTML, /<img id="scene-main" loading="lazy" decoding="async" src=/);
});

test('an input clip is fetched when its card comes near the screen, and is still there when the card is finished', () => {
  const watched = `<script>
var IntersectionObserver = window.IntersectionObserver = function (cb) {
  window.show = function () { cb([{ isIntersecting: true }]); };
  this.observe = this.disconnect = function () {};
};
var state = null;`;
  const c = mountCard(widgetHtml(UI.generation).replace('<script>\nvar state = null;', () => watched));
  const running = { widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video_from_video', generation_id: 'g', reference_videos: ['https://media.kolbo.ai/in.mp4'] };
  c.deliver({ structuredContent: running });
  const clip = () => c.$('video.k-ref-thumb').getAttribute('src');
  assert.equal(clip(), null, 'the clip was fetched for a card nobody looks at');
  c.context.window.show();
  assert.match(String(clip()), /in\.mp4#t=0\.1$/);
  c.deliver({ structuredContent: { ...running, phase: 'completed', urls: ['https://media.kolbo.ai/out.mp4'] } });
  assert.match(String(clip()), /in\.mp4#t=0\.1$/, 'the finished card lost its input clip');
});

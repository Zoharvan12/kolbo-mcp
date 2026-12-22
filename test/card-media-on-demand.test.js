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

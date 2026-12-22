'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMediaTools } = require('../src/tools/media');
const { registerProjectTools } = require('../src/tools/projects');

function handlerOf(register, name, client) {
  let handler;
  register({ tool(tool, ...args) { if (tool === name) handler = args.at(-1); } }, client);
  return handler;
}

const row = (id, over = {}) => ({
  id, filename: id, media_type: 'image',
  url: `https://media.kolbo.ai/${id}-4k.png`, thumbnail_url: `https://media.kolbo.ai/${id}-512.webp`, ...over,
});

// F034 / F159: the API ships a 512px copy; tiles drawn at under 200px must use it.
test('media library tiles use the small copy and keep the original for the lightbox', async () => {
  const list = handlerOf(registerMediaTools, 'list_media', {
    async get() {
      return { media: [row('a'), row('b', { thumbnail_url: null }), row('c', { media_type: 'video', url: 'https://media.kolbo.ai/c.mp4' })], pagination: null };
    },
  });
  const [a, b, c] = (await list({})).structuredContent.items;
  assert.equal(a.thumbnail, 'https://media.kolbo.ai/a-512.webp');
  assert.equal(a.url, 'https://media.kolbo.ai/a-4k.png');
  assert.equal(b.thumbnail, 'https://media.kolbo.ai/b-4k.png', 'an image without a small copy yet still shows');
  assert.equal(c.thumbnail, 'https://media.kolbo.ai/c-512.webp');
});

test('project covers built from recent images use the small copies', async () => {
  const list = handlerOf(registerProjectTools, 'list_projects', {
    async get(url) {
      if (url.startsWith('/v1/media')) return { media: [row('m1'), row('m2'), row('m3', { thumbnail_url: null }), row('m4')] };
      return { projects: [{ id: 'thumb-project', name: 'P', role: 'owner' }], pagination: null };
    },
  });
  const [p] = (await list({})).structuredContent.items;
  assert.deepEqual(p.thumbnails, [
    'https://media.kolbo.ai/m1-512.webp', 'https://media.kolbo.ai/m2-512.webp',
    'https://media.kolbo.ai/m3-4k.png', 'https://media.kolbo.ai/m4-512.webp',
  ]);
});

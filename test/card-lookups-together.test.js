'use strict';
// The model, preset, Visual DNA and moodboard names on a card do not depend on each other.
const test = require('node:test');
const assert = require('node:assert/strict');
const { uiGenerating, uiCompleted } = require('../src/tools/_shared');

const ANSWERS = {
  '/v1/models': { models: [{ identifier: 'veo-x', name: 'Veo X', type: 'text_to_video' }] },
  '/v1/presets': { presets: [{ id: 'p1', name: 'Film look' }] },
  '/v1/visual-dna': { visual_dnas: [{ id: 'd1', name: 'Mia', thumbnail: 'https://media.kolbo.ai/mia.png' }] },
  '/v1/moodboards': { moodboards: [{ id: 'm1', name: 'Neon' }] },
};
/** Holds every answer until nothing new is asked for, and notes which lookups were waiting together. */
function client(name) {
  const rounds = [];
  let waiting = [];
  const ask = (url) => new Promise((done) => {
    if (!waiting.length) {
      setTimeout(() => { const now = waiting; waiting = []; rounds.push(now.map((w) => w.route).sort()); now.forEach((w) => w.done(ANSWERS[w.route] || {})); }, 20);
    }
    waiting.push({ route: url.split('?')[0], done });
  });
  // apiBase: the model list is kept per address, and each test starts without one.
  return { rounds, apiBase: name, baseUrl: 'http://127.0.0.1:9/api', apiKey: `fake-${name}`, get: ask, request: (method, url) => ask(url) };
}
const SETTINGS = { preset_id: 'p1', visual_dna_ids: ['d1'], moodboard_id: 'm1', resolution: '1080p' };
const ALL = Object.keys(ANSWERS).sort();
const names = (c) => [c.model_name, c.settings.preset_name, c.visual_dnas[0].name, c.moodboards[0].name, c.settings.resolution, c.count];

test('a new card asks for all its names at once', async () => {
  const c = client('generating');
  const out = await uiGenerating({ tool: 'generate_video', kind: 'video', client: c, model: 'veo-x', prompt: 'x', count: 1, gen: { generation_id: 'g1' }, settings: SETTINGS });
  assert.deepEqual(c.rounds[0], ALL);
  assert.deepEqual(names(out.structuredContent), ['Veo X', 'Film look', 'Mia', 'Neon', '1080p', 1]);
});

test('a finished card asks for all its names at once', async () => {
  const c = client('completed');
  const out = await uiCompleted({ tool: 'generate_video', kind: 'video', client: c, model: 'veo-x', prompt: 'x', count: 1, urls: ['https://media.kolbo.ai/a.mp4'], settings: SETTINGS }, '{}');
  assert.deepEqual(c.rounds[0], ALL);
  assert.deepEqual(names(out.structuredContent), ['Veo X', 'Film look', 'Mia', 'Neon', '1080p', 1]);
});

test('a finished card without settings still gets none', async () => {
  const out = await uiCompleted({ tool: 'generate_video', kind: 'video', client: client('bare'), model: 'veo-x', urls: ['https://media.kolbo.ai/a.mp4', 'https://media.kolbo.ai/b.mp4'] }, '{}');
  for (const key of ['settings', 'visual_dnas', 'moodboards']) assert.equal(key in out.structuredContent, false, key);
  assert.equal(out.structuredContent.count, 2);
});

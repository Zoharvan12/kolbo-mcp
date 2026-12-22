'use strict';
// The hosted connector serves every account from one process: what one key may see must
// never reach a card made with another key.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src');
const KolboClient = require('../src/client');
const { uiCompleted } = require('../src/tools/_shared');

const API = { apiBase: 'https://example.test/api' };
const DNA = 'a'.repeat(24);
const BOARD = 'b'.repeat(24);
const PRESET = 'c'.repeat(24);
const url = (name) => `https://media.kolbo.ai/${name}.png`;

/** One API for every session of this process. `library(key)` is what that account may see. */
function api(t, library) {
  const calls = [];
  t.mock.method(global, 'fetch', async (address, init = {}) => {
    const path = new URL(address).pathname.replace(/^\/api/, '');
    const key = init.headers['X-API-Key'];
    calls.push(`${key} ${init.method} ${path}`);
    const body = {
      '/v1/visual-dna': { visual_dnas: library(key).dnas || [] },
      '/v1/moodboards': { moodboards: library(key).boards || [] },
      '/v1/presets': { presets: library(key).presets || [] },
      '/v1/models': { models: [] },
      '/v1/generate/video': { success: true, generation_id: 'g1' },
    }[path];
    return { ok: !!body, status: body ? 200 : 404, statusText: '', headers: { get: () => null }, json: async () => body || { success: false, error: 'Not found' } };
  });
  return calls;
}

/** The card a new session of this account gets for a video with these arguments. */
async function videoCard(t, apiKey, args) {
  const server = createServer({ ...API, apiKey, apps: true });
  t.after(() => server.close());
  return (await server._registeredTools.generate_video.handler({ prompt: 'x', model: 'm', ...args }, {})).structuredContent;
}

test('another account that passes the id of a private Visual DNA gets the bare id', async (t) => {
  api(t, (key) => (key === 'dna-owner' ? { dnas: [{ id: DNA, name: 'Unreleased face', sheet_url: url('sheet'), images: [url('one')] }] } : {}));
  assert.equal((await videoCard(t, 'dna-owner', { visual_dna_ids: [DNA] })).visual_dnas[0].name, 'Unreleased face');
  assert.deepEqual((await videoCard(t, 'dna-other', { visual_dna_ids: [DNA] })).visual_dnas, [{ id: DNA, name: DNA, thumbnail: null }]);
});

test('another account that passes the id of a private preset gets no name for it', async (t) => {
  api(t, (key) => (key === 'preset-owner' ? { presets: [{ id: PRESET, name: 'House look', thumbnail_url: url('look') }] } : {}));
  assert.equal((await videoCard(t, 'preset-owner', { preset_id: PRESET })).settings.preset_name, 'House look');
  assert.deepEqual((await videoCard(t, 'preset-other', { preset_id: PRESET })).settings.preset_name, undefined);
});

test('another account that passes the id of a private moodboard gets the bare id', async (t) => {
  api(t, (key) => (key === 'board-owner' ? { boards: [{ id: BOARD, name: 'Secret campaign', thumbnail_url: url('board') }] } : {}));
  const card = async (apiKey) => (await uiCompleted({
    client: new KolboClient({ ...API, apiKey }), tool: 'generate_image', kind: 'image', urls: [url('x')], settings: { moodboard_id: BOARD },
  }, '{}')).structuredContent;
  assert.equal((await card('board-owner')).moodboards[0].name, 'Secret campaign');
  assert.deepEqual((await card('board-other')).moodboards, [{ id: BOARD, name: BOARD, thumbnail: null }]);
});

test('a renamed Visual DNA shows its new name within minutes, however busy the others are', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let name = 'Old name';
  const calls = api(t, (key) => ({ dnas: [{ id: DNA, name: key === 'renamer' ? name : 'Theirs', images: [] }] }));
  const shown = async (key) => (await videoCard(t, key, { visual_dna_ids: [DNA] })).visual_dnas[0].name;
  assert.equal(await shown('renamer'), 'Old name');
  name = 'New name';
  for (let minute = 0; minute < 6; minute++) {
    t.mock.timers.tick(60000);
    assert.equal(await shown('busy'), 'Theirs');
  }
  assert.equal(await shown('renamer'), 'New name');
  assert.equal(calls.filter((c) => c === 'busy GET /v1/visual-dna').length, 2, 'one list read per five minutes, not one per card');
});

test('cards that come together read the list once, and not every account is kept for ever', async (t) => {
  const calls = api(t, () => ({ dnas: [{ id: DNA, name: 'Mine', images: [] }] }));
  const reads = (key) => calls.filter((c) => c === `${key} GET /v1/visual-dna`).length;
  await Promise.all([1, 2, 3, 4].map(() => videoCard(t, 'acct-0', { visual_dna_ids: [DNA] })));
  assert.equal(reads('acct-0'), 1);
  for (let i = 1; i < 260; i++) await videoCard(t, `acct-${i}`, { visual_dna_ids: [DNA] });
  await videoCard(t, 'acct-259', { visual_dna_ids: [DNA] });
  await videoCard(t, 'acct-0', { visual_dna_ids: [DNA] });
  assert.equal(reads('acct-259'), 1, 'a recent account was read again');
  assert.equal(reads('acct-0'), 2, 'the oldest of 260 accounts is still in memory');
});

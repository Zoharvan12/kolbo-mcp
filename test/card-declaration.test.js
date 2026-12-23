'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('../src');

const row = { id: 'a1', _id: 'a1', slug: 'a1', name: 'One', title: 'One', status: 'completed', type: 'image' };
// One answer that every list tool can read: a row under each name the API uses.
const answer = { status: true, success: true, count: 1, total: 1 };
for (const key of ['agents', 'skills', 'trends', 'runs', 'avatars', 'projects', 'sessions', 'docs', 'folders', 'items', 'media', 'voices', 'moodboards',
  'color_palettes', 'palettes', 'styles', 'presets', 'visual_dnas', 'sources', 'meetings', 'assets', 'models', 'fonts']) answer[key] = [row];

test('a list tool that answers with a card announces that card in tools/list', async () => {
  const api = http.createServer((_, res) => res.setHeader('content-type', 'application/json').end(JSON.stringify(answer)));
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const server = createServer({ apiKey: 'kolbo_test_x', apiBase: `http://127.0.0.1:${api.address().port}`, apps: true });
  const tools = server._registeredTools;
  const withCard = [], wrong = [];
  for (const name of Object.keys(tools).filter((n) => n.startsWith('list_'))) {
    let result;
    try { result = await (tools[name].handler || tools[name].callback)({}, {}); } catch { continue; } // needs an argument
    const uri = result?._meta?.['ui/resourceUri'];
    if (!uri) continue;
    withCard.push(name);
    if (tools[name]._meta?.['ui/resourceUri'] !== uri) wrong.push(name);
  }
  await new Promise((r) => { api.close(r); api.closeAllConnections(); });
  for (const name of ['list_skills', 'list_agents', 'list_trends', 'list_trend_runs', 'list_avatars']) assert.ok(withCard.includes(name), name + ' sent no card');
  assert.deepEqual(wrong, [], 'apps that open cards from tools/list never open one for these');
});

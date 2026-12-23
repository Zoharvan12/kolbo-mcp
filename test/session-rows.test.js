'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerProjectTools } = require('../src/tools/projects');

const SESSION = '66f0c0de0000000000000001';
const PROJECT = '66aa00000000000000000005';

// F042: docs/WIDGET-DESIGN.md rule 8, "Never show an id".
test('a session row shows its types and date, and keeps the ids for the agent only', async () => {
  let list;
  registerProjectTools({ tool(name, ...rest) { if (name === 'list_sessions') list = rest.at(-1); } }, {
    async get() {
      return {
        sessions: [{ session_id: SESSION, name: 'Hero shots', type: 'image|image_edit', types: ['image', 'image_edit'], project_id: PROJECT, updated_at: '2026-12-01T00:00:00Z' }],
        pagination: { page: 1, limit: 20, returned: 1, has_more: false },
      };
    },
  });
  const res = await list({});
  const [item] = res.structuredContent.items;
  assert.equal(item.title, 'Hero shots');
  assert.equal(item.subtitle, 'image, image_edit · 2026-12-01');
  assert.equal(item.id, SESSION);
  assert.equal(item.project_id, PROJECT, 'hosts that hide the text still tell the agent which project it is in');
  for (const key of ['title', 'subtitle', 'badge', 'meta']) assert.doesNotMatch(String(item[key] || ''), /[a-f0-9]{24}/);
  // The text answer is unchanged.
  const [row] = JSON.parse(res.content[0].text).sessions;
  assert.equal(row.session_id, SESSION);
  assert.equal(row.project_id, PROJECT);
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAgentTools } = require('../src/tools/agents');

async function list(agents, args = {}, tool = 'list_skills') {
  let handler;
  registerAgentTools({ tool(name, ...rest) { if (name === tool) handler = rest.at(-1); } }, {
    async get() { return { agents, count: agents.length, pagination: { page: 1, limit: 50, total: agents.length, has_more: false } }; },
  });
  const res = await handler(args);
  return { raw: res.content[0].text, text: JSON.parse(res.content[0].text), sc: res.structuredContent };
}
const skill = (i, description) => ({
  id: String(i).padStart(24, '6'), name: `Skill ${i}`, description, emoji: null, thumbnail: null,
  is_global: false, file_ids: [], created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z',
});
const LONG = 'You are a senior "deck" writer.\nRule: keep every slide short.\n'.repeat(60).slice(0, 3000);

// F126
test('a long skills list stays readable: every name, shortened text, clearly marked', async () => {
  const { raw, text, sc } = await list(Array.from({ length: 50 }, (_, i) => skill(i, i === 7 ? 'Short one' : LONG)));
  assert.ok(raw.length < 20000, `text is ${raw.length} characters`);
  assert.ok(JSON.stringify(sc).length < 25000, `structured is ${JSON.stringify(sc).length} characters`);
  assert.deepEqual(text.agents.map((a) => a.name), Array.from({ length: 50 }, (_, i) => `Skill ${i}`));
  assert.ok(text.agents[0].description.length > 40);
  assert.equal(text.agents[0].description_truncated, true);
  assert.equal(text.agents[7].description, 'Short one');
  assert.equal('description_truncated' in text.agents[7], false);
  // A shortened text saved back with update_skill would destroy the rest of it.
  for (const hint of [text._hint, sc._hint]) {
    assert.match(hint, /list_skills/);
    assert.match(hint, /search/);
    assert.match(hint, /update_skill/);
  }
  assert.equal(sc.items[0].description_truncated, true);
  assert.equal('description_truncated' in sc.items[7], false);
  assert.match((await list(Array.from({ length: 50 }, (_, i) => skill(i, LONG)), {}, 'list_agents')).text._hint, /list_agents.*update_agent/);
});

test('one skill always comes back whole, however long', async () => {
  const huge = LONG.repeat(10);
  const { text, sc } = await list([skill(1, huge)], { search: 'Skill 1' });
  assert.equal(text.agents[0].description, huge);
  assert.equal(sc.items[0].description, huge, 'card hosts hide the text, so the full words are in the structured result too');
  assert.ok(sc.items[0].subtitle.length <= 161, 'the card row shows a line or two, not the whole skill');
  assert.equal(text._hint, undefined);
});

test('a small list is exactly what it was', async () => {
  const agents = [skill(1, 'You write briefs.'), skill(2, null)];
  const { raw, sc } = await list(agents);
  assert.equal(raw, JSON.stringify({ agents, count: 2, pagination: { page: 1, limit: 50, total: 2, has_more: false } }, null, 2));
  assert.equal(sc.items[0].subtitle, 'You write briefs.');
  assert.equal(sc._hint, undefined);
});

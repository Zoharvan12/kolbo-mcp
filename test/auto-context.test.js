const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');
const { _reset } = require('../src/context');

const MINE = { id: 'p-default', name: 'API Generations', is_default: true, role: 'owner' };
const ACME = { id: 'p-acme', name: 'Acme', role: 'owner' };
const brain = (projectId, projectName, extra = {}) => ({
  status: true, success: true,
  data: { projectId, projectName, profile: '', rules: [], cast: [], brandRules: [], playbooks: [], globalRules: [{ id: 'g1', content: 'Always answer in Hebrew' }], ...extra },
});
const ACME_BRAIN = brain('p-acme', 'Acme', {
  profile: 'A shoe brand', rules: [{ id: 'r1', content: 'Warm light' }, { id: 'r2', content: 'Logo bottom right', pinned: true }],
  cast: [{ id: 'd1', name: 'Dana', type: 'character' }], playbooks: [{ kind: 'skill', slug: 'launch', name: 'Launch', enabled: true }],
});

/** A stand-in API. `over` replaces single answers; a function gets (req, res). */
async function connect(t, { over = {}, key = 'kolbo_live_test', opts = { autoContext: true } } = {}) {
  _reset();
  const hits = [];
  const api = http.createServer((req, res) => {
    const path = req.url.replace('/api', '');
    hits.push(path);
    const routes = {
      '/v1/models': { count: 1, models: [{ identifier: 'm1', name: 'Model One', credit: 1, types: ['text_to_img'], summary: 'Good' }] },
      '/v1/projects': { projects: path.includes('search=') ? [ACME] : [MINE, ACME] },
      '/v1/projects/p-acme': { project: ACME },
      '/v1/media': { media: [] },
      '/v1/brain/projects/p-default': brain('p-default', 'API Generations'),
      '/v1/brain/projects/p-acme': ACME_BRAIN,
      ...over,
    };
    const answer = routes[path.split('?')[0]];
    if (typeof answer === 'function') return answer(req, res);
    res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(answer || { success: false, message: 'Not found' }));
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const server = createServer({ apiKey: key, apiBase: `http://127.0.0.1:${api.address().port}/api`, apps: true, ...opts });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(b);
  t.after(async () => { await client.close(); api.closeAllConnections(); api.close(); });
  return { hits, client, call: (name, args = {}) => client.callTool({ name, arguments: args }) };
}
const contextOf = (r) => r.content.map((c) => c.text).find((x) => /^KOLBO CONTEXT/.test(x)) || '';

test('list_models brings the conventions and the saved preferences, in text and in structuredContent', async (t) => {
  const { call } = await connect(t);
  const r = await call('list_models', { type: 'text_to_img' });
  assert.match(contextOf(r), /@Name/);
  assert.match(contextOf(r), /Always answer in Hebrew/);
  assert.equal(r.structuredContent.kolbo_context, contextOf(r));
  assert.match(r.content[0].text, /^Available text_to_img models/);
  assert.equal(r.structuredContent.widget, 'catalog');
});

test('the Kobi app gets the same context without the pointer to the skill tool', async (t) => {
  const other = contextOf(await (await connect(t)).call('list_models', { type: 'text_to_img' }));
  const kobi = contextOf(await (await connect(t, { opts: { autoContext: true, host: 'kobi' } })).call('list_models', { type: 'text_to_img' }));
  assert.match(other, /read_kolbo_skill/);
  assert.ok(!kobi.includes('read_kolbo_skill'));
  assert.equal(kobi, other.split('\n').filter((line) => !line.includes('read_kolbo_skill')).join('\n'));
  assert.match(kobi, /Always answer in Hebrew/);
});

test('project_id on list_models adds that project, pinned rules first', async (t) => {
  const { call } = await connect(t);
  const ctx = contextOf(await call('list_models', { type: 'text_to_img', project_id: 'p-acme' }));
  for (const part of ['Project "Acme"', 'A shoe brand', '@Dana', 'skill/launch', 'Always answer in Hebrew']) assert.ok(ctx.includes(part), part);
  assert.ok(ctx.indexOf('Logo bottom right') < ctx.indexOf('Warm light'));
});

test('a project search with one match and get_project bring the brain; a full listing does not', async (t) => {
  const { call } = await connect(t);
  const found = await call('list_projects', { search: 'acme' });
  assert.match(contextOf(found), /Logo bottom right/);
  assert.equal(JSON.parse(found.content[0].text).projects[0].id, 'p-acme');
  assert.equal(contextOf(await call('list_projects')), '');
  assert.match(contextOf(await call('get_project', { project_id: 'p-acme' })), /Logo bottom right/);
});

test('an account with nothing saved, or without the brain, gets only the conventions', async (t) => {
  const { call } = await connect(t, { over: { '/v1/brain/projects/p-default': undefined } });
  const r = await call('list_models', { type: 'text_to_img' });
  assert.ok(!r.isError);
  assert.match(contextOf(r), /@Name/);
  assert.doesNotMatch(contextOf(r), /saved preferences, for every project/);
});

test('automatic notes never reach an agent as rules', async (t) => {
  // The API lists what its background analysis noted next to the rules people saved, marked note: true.
  const rules = [{ id: 'r1', content: 'Logo bottom right' }, { id: 'n1', content: 'Targets teenagers', note: true, learned: true }];
  const { call, hits } = await connect(t, { over: { '/v1/brain/projects/p-acme': brain('p-acme', 'Acme', { rules }) } });
  for (const [name, args] of [['get_project', {}], ['list_models', { type: 'text_to_img' }]]) {
    const ctx = contextOf(await call(name, { ...args, project_id: 'p-acme' }));
    assert.match(ctx, /Logo bottom right/);
    assert.doesNotMatch(ctx, /Targets teenagers/);
  }
  const read = JSON.parse((await call('get_project_brain', { project_id: 'p-acme' })).content[0].text);
  assert.deepEqual(read.rules.map((r) => r.id), ['r1']);
  assert.deepEqual(read.background_notes, ['Targets teenagers']);
  // sort=0: no brain read waits for the AI sort of new rules.
  const reads = hits.filter((h) => h.startsWith('/v1/brain/projects/'));
  assert.ok(reads.length >= 2 && reads.every((h) => h.endsWith('?sort=0')), reads.join(' '));
});

test('a brain without automatic notes reads as before', async (t) => {
  const { call } = await connect(t);
  const read = JSON.parse((await call('get_project_brain', { project_id: 'p-acme' })).content[0].text);
  assert.deepEqual(read.rules.map((r) => r.rule), ['Warm light', 'Logo bottom right']);
  assert.ok(!('background_notes' in read));
});

test('a slow brain never holds up the tool', async (t) => {
  const { call } = await connect(t, { over: { '/v1/brain/projects/p-default': () => {} } });
  const start = Date.now();
  const r = await call('list_models', { type: 'text_to_img' });
  assert.ok(Date.now() - start < 5000);
  assert.match(r.content[0].text, /^Available/);
});

test('two accounts in one process never see each other\'s rules', async (t) => {
  const one = await connect(t);
  assert.match(contextOf(await one.call('list_models', {})), /Hebrew/);
  // Same API address, second key: the API answers per key, so the cache must be per key too.
  const { withContext } = require('../src/context');
  const reply = { content: [{ type: 'text', text: 'x' }] };
  const clientFor = (apiKey, rule) => ({ apiKey, baseUrl: 'same', get: async (p) => (p.startsWith('/v1/projects') ? { projects: [MINE] } : { data: { ...brain('p-default', 'x').data, globalRules: [{ content: rule }] } }) });
  const a = await withContext('list_models', {}, clientFor('key-a', 'rule of A'), reply);
  const b = await withContext('list_models', {}, clientFor('key-b', 'rule of B'), reply);
  assert.match(contextOf(a), /rule of A/);
  assert.match(contextOf(b), /rule of B/);
  assert.doesNotMatch(contextOf(b), /rule of A/);
});

test('generation replies carry the project rules once, and a brain edit refreshes them', async () => {
  _reset();
  const { withContext } = require('../src/context');
  const reply = { content: [{ type: 'text', text: '{}' }] };
  let rule = 'old rule';
  const c = { apiKey: 'k', baseUrl: 'b', get: async () => ({ data: { ...ACME_BRAIN.data, rules: [{ content: rule }] } }) };
  const gen = () => withContext('generate_image', { project_id: 'p-acme' }, c, reply);
  assert.match(contextOf(await gen()), /old rule[\s\S]*not a reason to run this generation again/);
  assert.equal(await gen(), reply);
  rule = 'new rule';
  await withContext('update_brain_rule', {}, c, reply);
  assert.match(contextOf(await gen()), /new rule/);
  assert.equal(await withContext('generate_image', {}, c, reply), reply);
});

test('off by default, and failed calls stay untouched', async (t) => {
  const { call, hits } = await connect(t, { opts: {} });
  assert.equal(contextOf(await call('list_models', {})), '');
  assert.ok(!hits.some((h) => h.includes('/brain/')));
  const { withContext } = require('../src/context');
  const failed = { isError: true, content: [{ type: 'text', text: 'no' }] };
  assert.equal(await withContext('list_models', {}, { apiKey: 'k', baseUrl: 'b' }, failed), failed);
});

test('read_kolbo_skill: index, one file, and no way out of the skill folder', async (t) => {
  const { call } = await connect(t);
  assert.match((await call('read_kolbo_skill')).content[0].text, /Routing Index[\s\S]*references\/models\/seedance\.md/);
  assert.match((await call('read_kolbo_skill', { file: 'kolbo://skill/references/models/seedance.md' })).content[0].text, /Seedance/);
  for (const file of ['../package.json', 'references/../../package.json', 'C:/Windows/win.ini']) assert.equal((await call('read_kolbo_skill', { file })).isError, true);
});

test('read_kolbo_skill reads a long file one section at a time', async (t) => {
  const { call } = await connect(t);
  const read = async (args) => (await call('read_kolbo_skill', args)).content[0].text;
  const whole = await read({ file: 'SKILL.md' });
  const headings = [...whole.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  assert.ok(headings.length > 20);
  const index = await read({});
  for (const heading of headings) {
    assert.ok(index.includes(heading), heading);
    const part = await read({ section: heading });
    assert.ok(part.startsWith(`## ${heading}`), heading);
    assert.equal((part.match(/^## /gm) || []).length, 1);
    assert.ok(whole.includes(part));
    // Kobi cuts a tool result at 50 KiB.
    assert.ok(Buffer.byteLength(part) < 50 * 1024, heading);
  }
  // No emoji or exact heading needed, and it works on any file.
  assert.match(await read({ file: 'SKILL.md', section: 'generation lifecycle' }), /^## .*Generation lifecycle/);
  assert.match(await read({ file: 'references/models/seedance.md', section: (await read({ file: 'references/models/seedance.md' })).match(/^## (.+)$/m)[1] }), /^## /);
  // An empty section is the same as none; an unknown one names the choices.
  assert.equal(await read({ file: 'SKILL.md', section: '' }), whole);
  const missing = await call('read_kolbo_skill', { file: 'SKILL.md', section: 'no such part' });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /Sections: Step 0/);
});

test('the start-here guidance comes first', async (t) => {
  const { client } = await connect(t);
  assert.match(client.getInstructions().slice(0, 900), /START HERE[\s\S]*list_models[\s\S]*read_kolbo_skill/);
});

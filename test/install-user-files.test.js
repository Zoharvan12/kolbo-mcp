'use strict';
// The real installer in throwaway homes: what it does to files the user already has.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BIN = path.join(__dirname, '..', 'bin', 'kolbo-mcp.js');
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath || e.path, e.name));

function install(t, command, seed) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-install-user-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const [file, body] of Object.entries(seed)) write(path.join(home, file), body);
  const r = spawnSync(process.execPath, [BIN, command], { encoding: 'utf8', input: '', timeout: 30000, env: {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, XDG_DATA_HOME: path.join(home, 'data'),
    APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
  } });
  assert.strictEqual(r.status, 0, r.stderr);
  return { home, out: r.stdout };
}
const cursor = (t, body) => { const r = install(t, 'install', { '.cursor/mcp.json': body }); return { ...r, after: fs.readFileSync(path.join(r.home, '.cursor', 'mcp.json'), 'utf8') }; };

for (const command of ['skill', 'install']) {
  test(`${command}: a hand-written kolbo skill is saved before ours goes in`, (t) => {
    const { home, out } = install(t, command, { '.claude/skills/kolbo/SKILL.md': 'MY OWN RULES', '.claude/skills/kolbo/brand/voice.md': 'mine' });
    const skills = path.join(home, '.claude', 'skills');
    assert.ok(fs.existsSync(path.join(skills, 'kolbo', '.kolbo-managed.json')), 'our skill is installed');
    const saved = files(home).filter((f) => f.endsWith('voice.md'));
    assert.strictEqual(saved.length, 1, 'the user file is gone');
    const backup = path.dirname(path.dirname(saved[0]));
    assert.strictEqual(fs.readFileSync(path.join(backup, 'SKILL.md'), 'utf8'), 'MY OWN RULES');
    assert.ok(out.includes(backup), 'the report names the saved copy');
    assert.deepStrictEqual(fs.readdirSync(skills), ['kolbo'], 'a second folder here would load as a second skill');
    // Nothing the backup created may make the next run think another app is installed.
    assert.ok(!fs.existsSync(path.join(home, '.kolbo')) && !fs.existsSync(path.join(home, '.agents')));
  });
}

test('an empty or Kolbo-made skill folder is replaced without a saved copy', (t) => {
  const { home, out } = install(t, 'skill', { '.agents/skills/kolbo/.kolbo-managed.json': '{}', '.agents/skills/kolbo/old.md': 'ours' });
  assert.ok(fs.existsSync(path.join(home, '.agents', 'skills', 'kolbo', 'SKILL.md')));
  assert.doesNotMatch(out, /previous copy/);
  assert.strictEqual(files(home).filter((f) => f.endsWith('old.md')).length, 0);
});

for (const [name, body] of [['a hidden Notepad marker', '\ufeff{"mcpServers":{}}'], ['an empty file', ''], ['only blank lines', '\r\n \n']]) {
  test(`${name} does not stop the setup`, (t) => {
    const { out, after } = cursor(t, body);
    assert.match(out, /✓ Cursor: configured/);
    assert.ok(JSON.parse(after).mcpServers.kolbo);
  });
}

for (const [name, body, why] of [
  ['a file with comments', '{\n // mine\n "mcpServers":{}}', /not valid JSON/],
  ['mcpServers as a list', '{"mcpServers": []}', /mcpServers in this file is not an object/],
  ['a file that holds null', 'null', /not a JSON object/],
]) {
  test(`${name} is left alone and named`, (t) => {
    const { home, out, after } = cursor(t, body);
    assert.strictEqual(after, body, 'the file must stay as it was');
    assert.match(out, why);
    assert.ok(out.includes(path.join(home, '.cursor', 'mcp.json')), 'the report names the file');
    assert.match(out, /Fix the file above, or add this by hand/);
    assert.doesNotMatch(out, /No supported agent found|configured/);
  });
}

test('an existing entry with a saved key or a pinned version is explained, not changed', (t) => {
  const body = JSON.stringify({ mcpServers: { kolbo: { command: 'npx', args: ['-y', '@kolbo/mcp@1.20.0'], env: { KOLBO_API_KEY: 'kolbo_live_dead' } } } });
  const { out, after } = cursor(t, body);
  assert.strictEqual(after, body);
  assert.match(out, /already set up/);
  assert.match(out, /uses the API key saved in this file; remove it to sign in with your browser/);
  assert.match(out, /pinned to 1\.20\.0; use @latest to get updates/);
  assert.doesNotMatch(out, /no API key needed|kolbo_live_dead/);
});

test('a plain existing entry keeps the short report', (t) => {
  const { out } = cursor(t, '{"mcpServers":{"kolbo":{"command":"npx","args":["-y","@kolbo/mcp@latest"]}}}');
  assert.match(out, /already set up {2}\(/);
  assert.match(out, /Done — no API key needed\./);
  assert.doesNotMatch(out, /pinned|API key saved/);
});

test('no agent at all still says so', (t) => {
  assert.match(install(t, 'install', {}).out, /No supported agent found/);
});

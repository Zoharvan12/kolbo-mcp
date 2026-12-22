'use strict';
// The hosted connector builds a server per request; the skill files must not be re-read each time.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { registerSkillResources, SKILL_DIR } = require('../src/skillResources');

test('only the first server reads the skill files; a resource is still read when asked for', async (t) => {
  const collect = () => { const rows = []; const count = registerSkillResources({ resource: (...row) => rows.push(row) }); assert.equal(count, rows.length); return rows; };
  const first = collect();
  assert.ok(first.length > 5);
  const touched = [];
  for (const name of ['readFileSync', 'readdirSync', 'existsSync']) {
    const real = fs[name];
    t.mock.method(fs, name, (file, ...rest) => { if (path.resolve(String(file)).startsWith(path.resolve(SKILL_DIR))) touched.push(name); return real(file, ...rest); });
  }
  const second = collect();
  assert.deepEqual(touched, []);
  const plain = (rows) => rows.map(([name, uri, meta]) => [name, uri, meta.description]);
  assert.deepEqual(plain(second), plain(first));
  const body = await second.find(([, uri]) => uri === 'kolbo://skill/SKILL.md')[3]();
  assert.ok(body.contents[0].text.length > 1000);
  assert.deepEqual(touched, ['readFileSync']);
});

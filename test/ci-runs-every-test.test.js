'use strict';
// CI named three test files; every other one was run by nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('every pull request runs the whole test folder', () => {
  const steps = fs.readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8')
    .split(/\r?\n/).filter((line) => !/^\s*#/.test(line)).map((line) => line.trim());
  const run = steps.indexOf('- run: node --test test/*.test.js');
  assert.notEqual(run, -1, 'ci.yml does not run the whole folder');
  assert.ok(run > steps.indexOf('- run: npm ci'));
  // The pattern is not recursive: a test in a subfolder would again be run by nothing.
  const nested = fs.readdirSync(__dirname, { recursive: true }).map(String).filter((f) => /[\\/]/.test(f) && f.endsWith('.test.js'));
  assert.deepEqual(nested, []);
});

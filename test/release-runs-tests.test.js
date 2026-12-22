'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lines = (name) => fs.readFileSync(path.join(__dirname, '../.github/workflows', name), 'utf8')
  .split(/\r?\n/).map((line) => line.trim()).filter((line) => !line.startsWith('#'));

test('a version goes to npm only after the whole test folder has passed', () => {
  const command = '- run: node --test test/*.test.js';
  assert.ok(lines('ci.yml').includes(command), 'pull requests run another command');
  const steps = lines('publish.yml');
  const run = steps.indexOf(command);
  assert.notEqual(run, -1, 'publish.yml never runs the tests');
  assert.ok(run > steps.indexOf('- run: npm ci'));
  assert.ok(run < steps.findIndex((line) => line.startsWith('npm publish')));
  // A failing step stops the job, unless someone lets it pass.
  assert.ok(!steps.some((line) => /^(continue-on-error|if):/.test(line)));
});

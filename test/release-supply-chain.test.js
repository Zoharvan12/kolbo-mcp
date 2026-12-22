'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('the release job scans the source for the known loader before it runs anything', () => {
  const root = path.join(__dirname, '..');
  const steps = fs.readFileSync(path.join(root, '.github/workflows/publish.yml'), 'utf8')
    .split(/\r?\n/).filter((line) => !/^\s*#/.test(line)).join('\n').split(/^ {6}- /m).slice(1);
  const at = (pattern) => steps.findIndex((step) => pattern.test(step));
  const scan = at(/^run: LC_ALL=C\.UTF-8 bash \.github\/scan-c2\.sh\s*$/);
  assert.notEqual(scan, -1, 'publish.yml never runs the scan');
  assert.ok(scan > at(/actions\/checkout@/), 'after the checkout');
  assert.ok(scan < at(/run: npm ci/) && scan < at(/npm publish/), 'before npm ci can run install scripts');
  assert.ok(fs.existsSync(path.join(root, '.github/scan-c2.sh')));
});

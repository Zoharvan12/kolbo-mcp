'use strict';
// A file once saved through Windows-1252 shipped garbled dashes in 91 tool descriptions. No source file may carry them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  return e.isDirectory() ? files(full) : /\.(js|json)$/.test(e.name) ? [full] : [];
});

test('no source file carries a byte-order mark or doubly encoded text', () => {
  const bad = files(path.join(__dirname, '..', 'src')).filter((f) => {
    const text = fs.readFileSync(f, 'utf8');
    return text.charCodeAt(0) === 0xfeff || /\u00e2[\u20ac\u201d\u2020\u2030]/.test(text);
  });
  assert.deepEqual(bad.map((f) => path.basename(f)), []);
});

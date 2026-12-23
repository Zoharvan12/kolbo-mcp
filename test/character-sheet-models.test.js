'use strict';
// Every model the tool recommends for its own `model` argument has to be one it accepts.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer } = require('./support/real-server');

test('generate_character_sheet only recommends models it can run', (t) => {
  const { tool } = realServer(t, {});
  const sheet = tool('generate_character_sheet');
  const accepted = sheet.inputSchema.shape.model.description.match(/Accepts ([^.]*\.\d[^.]*\.\d[^.]*)\./)[1];
  const models = sheet.description.match(/Models: (.*?) This tool does not run/)[1];
  // A sentence that sends the reader to another tool is not a recommendation for this one.
  const own = models.split(/(?<=\.)\s/).filter((s) => !/use generate_image/.test(s)).join(' ');
  const ids = own.match(/\b[a-z]+(?:-[a-z0-9.]+)+\b/g);
  assert.ok(ids.includes('nano-banana-2'));
  assert.deepEqual(ids.filter((id) => !accepted.includes(id)), []);
});

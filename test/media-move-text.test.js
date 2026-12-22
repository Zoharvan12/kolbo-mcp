'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMediaTools } = require('../src/tools/media');

// F117: the server takes 500, moves what it may and lists the rest.
test('the move tools describe what the server really does', () => {
  const tools = {};
  registerMediaTools({ tool(name, description, schema) { tools[name] = { description, schema }; } }, {});
  const bulk = tools.bulk_move_media;
  for (const text of [bulk.description, bulk.schema.media_ids.description]) {
    assert.match(text, /500/);
    assert.doesNotMatch(text, /1000/);
  }
  assert.doesNotMatch(bulk.description, /atomic|entire operation/i);
  assert.match(bulk.description, /rejected/);
  assert.match(bulk.description, /skipped_count/);
  // Edit access to the source project is the rule, not ownership of the file.
  for (const name of ['move_media', 'bulk_move_media', 'move_folder_contents']) {
    assert.match(tools[name].description, /edit access/i, name);
    assert.doesNotMatch(tools[name].description, /must own/i, name);
  }
});

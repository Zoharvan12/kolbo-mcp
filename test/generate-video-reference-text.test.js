'use strict';
// POST /v1/generate/video takes one reference image and animates it; more than one is refused.
// The text used to promise several, as a style guide.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer } = require('./support/real-server');

test('generate_video says what really happens to a reference image, and where several belong', (t) => {
  const { description, inputSchema } = realServer(t, {}).tool('generate_video');
  const field = inputSchema.shape.reference_images;
  assert.match(field.description, /^One image only/);
  assert.match(field.description, /starts from this picture/);
  assert.match(field.description, /generate_elements/);
  assert.match(field.description, /generate_first_last_frame/);
  assert.doesNotMatch(field.description + description, /max_reference_images|style ?\/ ?composition/);
  assert.match(description, /reference_images here takes one picture and animates it/);
  assert.deepEqual(field.parse(['https://x.test/a.png']), ['https://x.test/a.png'], 'still a list: callers send one');
});

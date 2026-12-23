'use strict';
// What a tool tells the agent before and after a call has to match what the server does.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerProjectTools } = require('../src/tools/projects');
const { registerReviewTools } = require('../src/tools/review');
const { registerMediaTools } = require('../src/tools/media');

function toolsOf(register, client = {}) {
  const tools = {};
  register({ tool(name, description, schema, run) { tools[name] = { description, schema, run }; } }, client);
  return tools;
}

test('a copied project with sessions left behind tells the agent to say so', async () => {
  const stats = { warning: '1 session could not be copied. They are still in the original project, so keep it.' };
  const { duplicate_project } = toolsOf(registerProjectTools, { post: async () => ({ data: { projectId: 'p2', stats } }) });
  const answer = JSON.parse((await duplicate_project.run({ project_id: 'p1' })).content[0].text);
  assert.deepEqual(answer.stats, stats);
  assert.match(answer._hint, /`stats\.warning`.*tell the user/);
});

test('a guest link for certain people asks for full email addresses', () => {
  const { allowed_emails } = toolsOf(registerReviewTools).create_review_share_link.schema;
  assert.ok(allowed_emails.isOptional());
  assert.match(allowed_emails.description, /Full email addresses only/);
});

// Before kolbo-api c543c4556 the server erases the whole run with its first file, after it only with the last.
// The delete cannot be undone, so the text has to hold for both.
test('deleting for good warns about the other files of the run, and says what an answer of 0 means', () => {
  const tools = toolsOf(registerMediaTools);
  for (const name of ['permanently_delete_media', 'bulk_permanently_delete_media']) {
    assert.doesNotMatch(tools[name].description, /when no other file of that run is left/);
    assert.match(tools[name].description, /NOT REVERSIBLE/);
  }
  assert.match(tools.permanently_delete_media.description, /may leave their session, and a kept song may no longer be extended or exported.*tell the user before they confirm/);
  assert.match(tools.bulk_permanently_delete_media.description, /same risk for kept files of a run as in `permanently_delete_media`: tell the user/);
  assert.match(tools.permanently_delete_media.description, /`deleted_count` is 0, nothing was deleted/);
});

test('a long text for the project knowledge is split before it is cut', () => {
  assert.match(toolsOf(registerProjectTools).add_project_context.schema.text.description, /first 60,000 characters.*split a longer text/);
});

test('folder tools name everyone who may change a folder', () => {
  const tools = toolsOf(registerMediaTools);
  for (const name of ['add_media_to_folder', 'remove_media_from_folder']) {
    assert.match(tools[name].description, /own the folder, be a shared member, or have edit rights on the project/);
  }
});

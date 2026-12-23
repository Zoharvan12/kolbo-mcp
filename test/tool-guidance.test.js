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

test('deleting for good says what stays, and what an answer of 0 means', () => {
  const tools = toolsOf(registerMediaTools);
  for (const name of ['permanently_delete_media', 'bulk_permanently_delete_media']) {
    assert.match(tools[name].description, /source generation record when no other file of that run is left/);
    assert.match(tools[name].description, /NOT REVERSIBLE/);
  }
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

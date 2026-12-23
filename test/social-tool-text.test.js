'use strict';
// Social Planner texts must name only what the platforms really allow through the API.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSocialTools } = require('../src/tools/social');

const reg = {};
registerSocialTools({ _registeredTools: reg, tool(name, description, shape, fn) { reg[name] = { description, shape, fn }; } }, {});

// ---- F139
test('comment and delete tools list only the platforms that support them', () => {
  assert.doesNotMatch(reg.list_social_comments.description, /Instagram, Facebook, Threads, YouTube/);
  assert.match(reg.list_social_comments.description, /Instagram, Facebook, Threads, LinkedIn/);
  assert.match(reg.moderate_social_comment.description, /Instagram, Facebook and Threads can hide/);
  assert.doesNotMatch(reg.moderate_social_comment.description, /YouTube (can|delete|removes)|and YouTube/);
  const del = reg.delete_published_social_post.description;
  for (const platform of ['Facebook', 'Threads', 'LinkedIn', 'X', 'Bluesky', 'Pinterest']) assert.match(del, new RegExp(`\\b${platform}\\b`));
  assert.match(del, /Instagram, TikTok and YouTube do not allow/);
});

// ---- F146: X is the one platform where posting costs credits
test('the posting tools say that posting to X spends credits, without naming a price', () => {
  for (const name of ['publish_social_post', 'cross_post_social', 'retry_social_post']) {
    const d = reg[name].description;
    assert.match(d, /X spends Kolbo credits/, name);
    assert.match(d, /tell the user (before|first)/i, name);
    assert.doesNotMatch(d, /\d+ credits?/, name);
  }
});

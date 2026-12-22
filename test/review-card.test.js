'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, flush } = require('./card-host');

const cut = (id, name = id) => ({ id, name, review_status: 'needs_review', current_version_index: 0,
  versions: [{ label: 'v1', url: `https://media.kolbo.ai/${id}.mp4`, media_type: 'video' }] });
const refused = (text) => ({ content: [{ type: 'text', text }], isError: true });
const calls = (w, name) => w.calls.filter((c) => c.name === name);
// A mounted card with its cuts delivered. tools: name -> (args) => CallToolResult (or a promise).
function open(payload, tools = {}) {
  const w = mount('review');
  w.window.kolbo.callTool = (name, args) => {
    w.calls.push({ name, args });
    return Promise.resolve(tools[name] ? tools[name](args) : { structuredContent: { success: true, comments: [] } });
  };
  w.window.__onResult(payload.content ? payload : { structuredContent: { widget: 'review', ...payload } });
  return w;
}
// Clicks go through one listener per area; `hit` maps the selector it looks for to the clicked node's attributes.
const clickOn = (w, id, hit) => w.node(id).onclick({ stopPropagation() {}, target: {
  closest: (sel) => (hit[sel] ? { getAttribute: (k) => hit[sel][k] ?? null } : null) } });
const loaded = (w, seconds) => { const v = w.node('vid'); v.duration = seconds; v.videoWidth = 1920; v.videoHeight = 1080; v.fire('loadedmetadata', {}); };
const text = (html) => html.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('F071: an empty review list is not an error', () => {
  const w = open({ success: true, assets: [], pagination: { page: 1, limit: 20, total: 0 } });
  assert.equal(w.node('error').hidden, true, 'an empty list shows the error box');
  assert.equal(w.node('empty').hidden, false);
  assert.equal(w.node('main').hidden, true);
  const failed = open(refused('Something broke'));
  assert.equal(failed.node('error').hidden, false, 'a failed call still is one');
  assert.equal(failed.node('empty').hidden, true);
});

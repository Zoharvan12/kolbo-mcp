'use strict';
// Saving a note takes a moment; what the user does meanwhile must survive the answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, flush } = require('./card-host');

const cut = (id) => ({ id, name: id, review_status: 'needs_review', current_version_index: 0,
  versions: [{ label: 'v1', url: `https://media.kolbo.ai/${id}.mp4`, media_type: 'video' }] });
/** Two cuts, and a server that saves a note only when the test calls save(). */
function open(comments = []) {
  const w = mount('review');
  const waiting = [];
  w.window.kolbo.callTool = (name, args) => {
    w.calls.push({ name, args });
    if (!/^(create|reply)_review_comment$/.test(name)) return Promise.resolve({ structuredContent: { success: true, comments } });
    return new Promise((done) => waiting.push(() => done({ structuredContent: { success: true, comment: { id: 'new' + w.calls.length, body: args.body, time_start: 0 } } })));
  };
  w.window.__onResult({ structuredContent: { widget: 'review', assets: [cut('a1'), cut('a2')], comments } });
  const press = (id, attr, value) => w.node(id).onclick({ stopPropagation() {}, target: { closest: (s) => (s === `[${attr}]` ? { getAttribute: () => value } : null) } });
  return Object.assign(w, {
    type: (text) => { w.node('ta').value = text; w.node('ta').oninput(); },
    box: () => w.node('ta').value,
    go: async (i) => { press('strip', 'data-i', i); await flush(); },
    reply: (id) => press('list', 'data-reply', id),
    save: async () => { waiting.shift()(); await flush(); },
  });
}

test('R32: text typed on another cut stays, and the posted note does not come back', async () => {
  const w = open();
  w.type('Note for cut one'); w.click('post');
  await w.go(1);
  w.type('Typing on cut two');
  await w.save();
  assert.equal(w.box(), 'Typing on cut two');
  assert.equal(w.node('post').disabled, false);
  await w.go(0);
  assert.equal(w.box(), '', 'the posted note is back in the box');
  assert.equal(w.node('post').disabled, true);
  assert.equal(w.html('list').split('Note for cut one').length, 2);
});

test('R32: a second note typed on the same cut stays, and a plain post still empties the box', async () => {
  const w = open();
  w.type('First'); w.click('post');
  w.type('Second');
  await w.save();
  assert.equal(w.box(), 'Second');
  w.click('post'); await w.save();
  assert.equal(w.box(), '');
  assert.equal(w.node('post').disabled, true);
});

test('R32: a refused note is still a draft on its own cut', async () => {
  const w = open();
  const call = w.window.kolbo.callTool;
  w.window.kolbo.callTool = (name, args) => (name === 'create_review_comment' ? Promise.reject(new Error('Server is busy')) : call(name, args));
  w.type('Keep me'); w.click('post');
  await w.go(1); await w.go(0);
  assert.equal(w.box(), 'Keep me');
});

test('R32: a reply stays under the note it answers', async () => {
  const w = open([{ id: 'n1', body: 'One', time_start: 1 }, { id: 'n2', body: 'Two', time_start: 2 }]);
  w.reply('n1');
  w.type('Answer to one'); w.click('post');
  w.reply('n2');
  await w.save();
  const [, one, two] = w.html('list').split('class="rv-note');
  assert.match(one, /One[\s\S]*Answer to one/);
  assert.doesNotMatch(two, /Answer to one/);
});

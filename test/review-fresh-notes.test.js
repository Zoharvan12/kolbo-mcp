'use strict';
// A new cut ships with an empty note list, and clients comment after the card was drawn.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, flush } = require('./card-host');

const cut = { id: 'a1', name: 'Cut 1', review_status: 'needs_review', current_version_index: 0,
  versions: [{ label: 'v1', url: 'https://media.kolbo.ai/a1.mp4', media_type: 'video' }] };
const note = { id: 'n1', body: 'Trim the bite shot', time_start: 2, author_kind: 'guest', guest_author: { name: 'Dana' } };
const NEW_CUT = { structuredContent: { widget: 'review', success: true, asset: cut, comments: [] } }; // create_review_asset, add_review_version
const notes = (...comments) => ({ structuredContent: { success: true, comments } });
/** server.answer is what list_review_comments says now. */
function open(server) {
  const w = mount('review');
  w.sent = [];
  w.window.kolbo.callTool = (name) => { w.calls.push(name); return Promise.resolve(server.answer()); };
  w.window.kolbo.sendMessage = (t) => { w.sent.push(t); return Promise.resolve({}); };
  w.window.__onResult(NEW_CUT);
  return w;
}
const send = async (w) => { w.click('agentBtn'); await flush(12); return w.node('msg').textContent; };

test('R31: a card opened again shows the notes the client left since, and sends them', async () => {
  const w = open({ answer: () => notes(note) });
  await flush();
  assert.match(w.html('list'), /Trim the bite shot/);
  assert.match(w.html('chips'), /1 open note</);
  assert.equal(await send(w), 'Sent to the agent.');
  assert.match(w.sent[0], /^Apply the 1 open Kolbo Review notes on "Cut 1" \(review asset a1\)/);
});

test('R31: a card left open looks for new notes before it says there are none', async () => {
  const server = { answer: () => notes() };
  const w = open(server);
  await flush();
  assert.match(w.html('list'), /No notes yet/);
  assert.equal(await send(w), 'No open notes to send.');
  assert.deepEqual(w.sent, []);
  assert.equal(w.node('agentBtn').disabled, false);
  server.answer = () => notes(note);
  assert.equal(await send(w), 'Sent to the agent.');
  assert.equal(w.sent.length, 1);
  assert.match(w.html('list'), /Trim the bite shot/);
});

test('R31: when the notes cannot be read, the agent is asked instead of refusing', async () => {
  const server = { answer: () => notes() };
  const w = open(server);
  await flush();
  server.answer = () => ({ isError: true, content: [{ type: 'text', text: 'Server is busy' }] });
  assert.equal(await send(w), 'Sent to the agent.');
  assert.match(w.sent[0], /^Apply the open Kolbo Review notes/);
});

test('R31: the same result sent again keeps the notes on screen and reads them only once', async () => {
  const w = open({ answer: () => notes(note) });
  await flush();
  w.window.__onResult(NEW_CUT); await flush();
  assert.match(w.html('list'), /Trim the bite shot/);
  assert.equal(w.calls.length, 1);
});

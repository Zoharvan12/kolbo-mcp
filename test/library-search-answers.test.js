'use strict';
// What a search answer tells the agent: the price, and what the library could not match.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMusicLibraryTools } = require('../src/tools/music_library');

function tool(register, wanted, answer, options) {
  let run;
  const reply = async () => answer;
  register({ tool(name, ...args) { if (name === wanted) run = args.at(-1); } }, { get: reply, post: reply }, options);
  return run;
}
const card = { apps: true };

test('licensed music says what this account pays, per track and in total', async () => {
  const answer = {
    cleanAccess: false, cleanTrackCredits: 40, total: 2,
    tracks: [{ id: 'a', title: 'New', cleanTrackCredits: 40 }, { id: 'b', title: 'Mine', cleanTrackOwned: true, cleanTrackCredits: 0 }],
  };
  for (const name of ['synci_search', 'synci_browse']) {
    const text = (await tool(registerMusicLibraryTools, name, answer)({})).content[0].text;
    assert.match(text, /This account pays 40 credits per track, once per track/);
    assert.match(text, /agreement BEFORE/);
    assert.match(text, /\[a\] New\n.*40 credits/);
    assert.match(text, /\[b\] Mine\n.*already bought, free/);
  }
  const shown = (await tool(registerMusicLibraryTools, 'synci_search', answer, card)({})).structuredContent;
  assert.match(shown.note, /pays 40 credits/);
  assert.deepEqual(shown.items.map((i) => [i.badge, i.price_credits, i.owned]), [['40 credits', 40, undefined], ['Purchased', undefined, true]]);
});

test('licensed music is said to be free only when the server says so', async () => {
  const tracks = [{ id: 'a', title: 'New' }];
  const text = async (extra) => (await tool(registerMusicLibraryTools, 'synci_search', { tracks, ...extra })({})).content[0].text;
  assert.match(await text({ cleanAccess: true, cleanTrackCredits: 40 }), /Clean tracks are free for this account/);
  assert.match(await text({}), /COSTS CREDITS/); // no price in the answer: ask first
  assert.match(await text({ tracks: null }), /No SYNCI tracks found/);
});

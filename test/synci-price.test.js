'use strict';
// Buying a clean SYNCI track charges at once, so the price has to be in the search answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

// Shapes from kolbo-api services/synci.js gateTrack / gateTracks.
const paid = { id: 't1', title: 'Sunny', artist: 'Bo', bpm: 120, durationSeconds: 100, cleanAccess: false, cleanTrackCredits: 77, previewAudioUrl: 'https://x.test/a.mp3' };
const owned = { id: 't2', title: 'Rain', artist: 'Bo', durationSeconds: 90, cleanTrackOwned: true, cleanTrackCredits: 0, previewAudioUrl: 'https://x.test/b.mp3' };
const answer = { success: true, tracks: [paid, owned], count: 2, total: 2, cleanAccess: false, cleanTrackCredits: 77 };
const line = (result, id) => result.content[0].text.split('\n\n').find((part) => part.includes(`[${id}]`));

for (const [name, route, args] of [
  ['synci_search', 'POST /v1/music-library/search', { query: 'sunny' }],
  ['synci_browse', 'GET /v1/music-library/catalog', {}],
]) {
  test(`${name} states the price and what is already bought`, async (t) => {
    const text = await realServer(t, { [route]: answer }).call(name, args);
    assert.match(text.content[0].text, /cleanTrackCredits: 77/);
    assert.match(line(text, 't1'), /77 credits/);
    assert.match(line(text, 't2'), /already bought/);
    assert.doesNotMatch(line(text, 't2'), /credits/);

    // Card hosts hand the model structuredContent and drop the text.
    const card = (await realServer(t, { [route]: answer }, { apps: true }).call(name, args)).structuredContent;
    assert.equal(card.clean_track_credits, 77);
    assert.equal(card.clean_access, false);
    assert.match(card.items[0].subtitle, /77 credits/);
    assert.match(card.items[1].subtitle, /already bought/);
  });
}

test('an account with free access is not shown a price', async (t) => {
  const { id, title, previewAudioUrl } = paid;
  const free = { success: true, tracks: [{ id, title, previewAudioUrl }], total: 1, cleanAccess: true, cleanTrackCredits: 77 };
  const result = await realServer(t, { 'POST /v1/music-library/search': free }, { apps: true }).call('synci_search', {});
  assert.doesNotMatch(result.content[0].text, /77/);
  assert.match(result.content[0].text, /cleanAccess: true/);
  assert.equal(result.structuredContent.clean_access, true);
  assert.equal(result.structuredContent.clean_track_credits, 0);
  assert.doesNotMatch(result.structuredContent.items[0].subtitle, /credits/);
});

test('the purchase says what it charged and does not pass a vendor balance off as the user\'s', async (t) => {
  const bought = { success: true, trackId: 't1', format: 'mp3', audioUrl: 'u', downloadUrl: 'd', purchasedCredits: 77, creditsRemaining: 4210 };
  const args = { track_id: 't1', request_id: 'abcdefgh1' };
  const out = json(await realServer(t, { 'POST /v1/music-library/clean/t1': bought }).call('synci_acquire_track', args));
  assert.equal(out.credits_charged, 77);
  assert.equal(out.credits_remaining, 4210);
  assert.match(out.credits_remaining_note, /not the user's Kolbo balance/i);
  const { purchasedCredits, ...freeOne } = bought;
  assert.equal(json(await realServer(t, { 'POST /v1/music-library/clean/t1': freeOne }).call('synci_acquire_track', args)).credits_charged, 0);
});

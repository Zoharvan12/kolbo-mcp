'use strict';
// What a search answer tells the agent: the price, and what the library could not match.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMusicLibraryTools } = require('../src/tools/music_library');
const { registerStockLibraryTools } = require('../src/tools/stock_library');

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
    tracks: [{ id: 'a', title: 'New', cleanAccess: false, cleanTrackCredits: 40 }, { id: 'b', title: 'Mine', cleanTrackOwned: true, cleanTrackCredits: 0 }],
  };
  for (const name of ['synci_search', 'synci_browse']) {
    const text = (await tool(registerMusicLibraryTools, name, answer)({})).content[0].text;
    assert.match(text, /This account pays 40 credits per track \(cleanTrackCredits: 40\), once per track/);
    assert.match(text, /agreement BEFORE/);
    assert.match(text, /\[a\] New\n.*40 credits/);
    assert.match(text, /\[b\] Mine\n.*already bought/);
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

test('a search says which filters it dropped and which sources did not answer', async () => {
  const music = { tracks: [{ id: 'a', title: 'New' }], relaxedFilters: ['mood', 'bpmMin'] };
  const dropped = /No exact match\. These filters were dropped.*: mood, bpmMin\. Tell the user\./;
  assert.match((await tool(registerMusicLibraryTools, 'synci_search', music)({})).content[0].text, dropped);
  assert.match((await tool(registerMusicLibraryTools, 'synci_search', music, card)({})).structuredContent.note, dropped);

  // The server names every filter a source could drop, set by this search or not.
  const relaxedFilters = ['lengthBucket', 'subcategory', 'category'];
  const sources = [{ source: 'kolbo-ai', relaxedFilters }, { source: 'pexels', relaxedFilters: undefined }, { source: 'pixabay', error: true }];
  const said = /^kolbo-ai had no exact match and dropped these filters, so its results may not match them: category\. Tell the user\. .*did not answer, so results may be missing: pixabay\./m;
  const found = await tool(registerStockLibraryTools, 'search_stock_media', { assets: [{ source: 'kolbo-ai', sourceId: '1' }], sources })({ category: 'Water' });
  assert.match(found.content[0].text, said);
  assert.match(found.structuredContent.note, said); // Kobi reads this one

  const one = await tool(registerStockLibraryTools, 'search_stock_media', { assets: [{ source: 'kolbo-ai', sourceId: '1' }], relaxedFilters })({ source: 'kolbo-ai', category: 'Water' });
  assert.match(one.structuredContent.note, /^No exact match\. These filters were dropped.*: category\. Tell the user\.$/);

  const none = (await tool(registerStockLibraryTools, 'search_stock_media', { assets: [], sources })({ category: 'Water' })).content[0].text;
  assert.match(none, /^No assets found\. These sources did not answer.*: pixabay\./);
});

test('a stock search does not name filters it did not set, or a source that gave no results', async () => {
  const relaxedFilters = ['peopleCount', 'copySpace', 'timeOfDay', 'setting', 'subject', 'orientation'];
  const sources = [{ source: 'kolbo-ai', relaxedFilters }, { source: 'pexels' }];
  const note = async (from, args, answer) => {
    const found = await tool(registerStockLibraryTools, 'search_stock_media', { assets: [{ source: from, sourceId: '1' }], ...answer })(args);
    assert.match(found.content[0].text, /^Found 1 asset:\n\n\[/);
    return found.structuredContent.note;
  };
  assert.equal(await note('pexels', { query: 'city skyline sunset' }, { sources }), undefined);
  assert.equal(await note('kolbo-ai', { query: 'city skyline sunset' }, { sources }), undefined);
  assert.equal(await note('kolbo-ai', { source: 'kolbo-ai', query: 'city' }, { relaxedFilters }), undefined);
  assert.equal(await note('pexels', { orientation: 'landscape' }, { sources }), undefined); // Pexels kept the filter
});

test('a search with nothing dropped or failed reads as before', async () => {
  const asset = { source: 'pexels', sourceId: '1', title: 'Rain' };
  for (const extra of [{}, { relaxedFilters: [], sources: [{ source: 'pexels' }] }]) {
    const found = await tool(registerStockLibraryTools, 'search_stock_media', { assets: [asset], ...extra })({});
    assert.match(found.content[0].text, /^Found 1 asset:/);
    assert.equal(found.structuredContent.note, undefined);
  }
});

test('an imported stock file names the project it landed in', async () => {
  const run = (libraryItem) => tool(registerStockLibraryTools, 'import_stock_asset', { libraryItem })({ source: 'pexels', id: '1', project_id: 'p2' });
  const item = (r) => JSON.parse(r.content[0].text.split('\n').slice(1).join('\n'));
  assert.equal(item(await run({ _id: 'm1', url: 'u', project_id: 'p2' })).project_id, 'p2');
  assert.equal('project_id' in item(await run({ _id: 'm1', url: 'u' })), false);
});

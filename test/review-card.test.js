'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { html, mount, flush } = require('./card-host');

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
const text = (markup) => markup.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('F071: an empty review list is not an error', () => {
  const w = open({ success: true, assets: [], pagination: { page: 1, limit: 20, total: 0 } });
  assert.equal(w.node('error').hidden, true, 'an empty list shows the error box');
  assert.equal(w.node('empty').hidden, false);
  assert.equal(w.node('main').hidden, true);
  const failed = open(refused('Something broke'));
  assert.equal(failed.node('error').hidden, false, 'a failed call still is one');
  assert.equal(failed.node('empty').hidden, true);
});

test('F072: a refused action says why', async () => {
  const tools = { create_review_comment: () => refused('Requires comment+ permission [INSUFFICIENT_PERMISSION]') };
  const w = open({ asset: cut('a1'), comments: [] }, tools);
  w.node('ta').value = 'Trim here';
  w.click('post'); await flush();
  assert.equal(w.node('msg').textContent, 'Note not saved: You do not have permission to do that on this review.');
  tools.create_review_comment = () => refused('Notes are closed for this cut. [REVIEW_CLOSED]');
  w.click('post'); await flush();
  assert.equal(w.node('msg').textContent, 'Note not saved: Notes are closed for this cut.');
  tools.create_review_comment = () => refused('');
  w.click('post'); await flush();
  assert.equal(w.node('msg').textContent, 'Note not saved: Request failed');
});

test('F072: a review that cannot open says why', () => {
  assert.equal(open(refused('Review asset not found. [NOT_FOUND]')).node('error').textContent, 'Review asset not found.');
  assert.equal(open(refused('Access denied [FORBIDDEN]')).node('error').textContent, 'You do not have access to this review.');
  assert.match(open(refused('')).node('error').textContent, /^Review unavailable/);
  assert.ok(open(refused('x'.repeat(900))).node('error').textContent.length <= 200);
});

test('F074: a half-written note stays with its own cut', () => {
  const w = open({ assets: [cut('a1'), cut('a2')] });
  const pick = (i) => clickOn(w, 'strip', { '[data-i]': { 'data-i': i } });
  loaded(w, 12);
  w.node('scrub').fire('pointerdown', { clientX: 50, pointerId: 1 }); // the stub's bar is 100px wide: 0:06
  w.node('ta').value = 'Trim the bite shot';
  pick(1);
  assert.equal(w.node('ta').value, '', 'the note followed the user to the other cut');
  assert.equal(w.node('post').disabled, true);
  pick(0);
  assert.equal(w.node('ta').value, 'Trim the bite shot');
  assert.equal(w.node('tcBtn').textContent, '@ 0:06');
  assert.equal(w.node('vid').currentTime, 6);
  assert.equal(w.node('post').disabled, false);
  pick(1); pick(0);
  assert.equal(w.node('ta').value, 'Trim the bite shot', 'the draft survives more than one switch');
  // A reply belongs to its parent note, so it is dropped with it.
  clickOn(w, 'list', { '[data-reply]': { 'data-reply': 'n1' } });
  w.node('ta').value = 'a reply';
  pick(1); pick(0);
  assert.equal(w.node('ta').value, '');
});

test('F075: notes that could not be loaded are not "0 notes"', async () => {
  let answer = () => refused('Server is busy');
  const w = open({ asset: cut('a1') }, { list_review_comments: () => answer() });
  await flush();
  assert.doesNotMatch(w.html('chips'), /open note/, 'a failed read counted as zero notes');
  assert.doesNotMatch(w.html('list'), /No notes yet/);
  assert.match(text(w.html('list')), /Notes could not be loaded\. Server is busy Try again/);
  clickOn(w, 'filter', { '[data-f]': { 'data-f': 'all' } }); await flush();
  assert.equal(calls(w, 'list_review_comments').length, 1, 'redrawing the list must not call the host again');
  answer = () => ({ structuredContent: { success: true, comments: [{ id: 'n1', body: 'Cut earlier', time_start: 2 }] } });
  clickOn(w, 'list', { '[data-retry]': {} }); await flush();
  assert.equal(calls(w, 'list_review_comments').length, 2);
  assert.match(w.html('list'), /Cut earlier/);
  assert.match(w.html('chips'), /1 open note</);
});

test('F075: a note posted while the others are missing does not become the whole list', async () => {
  let notes = refused('Server is busy');
  const w = open({ asset: cut('a1') }, {
    list_review_comments: () => notes,
    create_review_comment: () => ({ structuredContent: { success: true, comment: { id: 'n2', body: 'Louder', time_start: 0 } } }),
  });
  await flush();
  notes = { structuredContent: { success: true, comments: [{ id: 'n1', body: 'Cut earlier', time_start: 2 }, { id: 'n2', body: 'Louder', time_start: 0 }] } };
  w.node('ta').value = 'Louder';
  w.click('post'); await flush();
  assert.equal(calls(w, 'list_review_comments').length, 2, 'the full list was not read again');
  assert.match(w.html('list'), /Cut earlier/);
  assert.match(w.html('chips'), /2 open notes</);
  assert.equal(w.node('msg').textContent, 'Note posted.');
});

test('F073: "Send notes to agent" reports what really happened', async () => {
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (t) => { copied.push(t); } } } });
  const note = { id: 'n1', body: 'Cut earlier', time_start: 2 };
  const send = async (comments, answer) => {
    const w = open({ asset: cut('a1'), comments });
    const sent = [];
    w.window.kolbo.sendMessage = (t) => { sent.push(t); return answer(); };
    w.click('agentBtn'); await flush();
    return { w, sent, said: w.node('msg').textContent };
  };
  assert.equal((await send([note], () => Promise.resolve({}))).said, 'Sent to the agent.');
  for (const no of [() => Promise.reject(new Error('unsupported')), () => Promise.resolve({ isError: true }), () => { throw new Error('no such method'); }]) {
    assert.match((await send([note], no)).said, /did not take the message/, 'a refused message was reported as sent');
    assert.match(copied.pop(), /review asset a1/, 'the refused text must be on the clipboard');
  }
  const none = await send([{ ...note, resolved: true }], () => Promise.resolve({}));
  assert.deepEqual(none.sent, []);
  assert.equal(none.said, 'No open notes to send.');
  // Some hosts deliver the message and never answer: unknown, not refused, not surely sent.
  const silent = await send([note], () => new Promise(() => {}));
  assert.equal(silent.w.node('agentBtn').disabled, true);
  silent.w.drain(1500);
  assert.match(silent.w.node('msg').textContent, /If nothing happens there/);
  assert.equal(silent.w.node('agentBtn').disabled, false);
  const gaveUp = await send([note], () => Promise.reject(Object.assign(new Error('no answer'), { code: 'KOLBO_HOST_TIMEOUT' })));
  assert.doesNotMatch(gaveUp.said, /did not take/);
});

test('F076: the player works from the keyboard', () => {
  globalThis.requestAnimationFrame = () => {};
  const page = html('review');
  const tag = (id) => page.match(new RegExp('<div[^>]* id="' + id + '"[^>]*>'))[0];
  assert.match(tag('stage'), /role="button"/); assert.match(tag('stage'), /tabindex="0"/);
  assert.match(tag('scrub'), /role="slider"/); assert.match(tag('scrub'), /tabindex="0"/);
  const w = open({ asset: cut('a1'), comments: [] });
  const vid = w.node('vid'), stage = w.node('stage'), scrub = w.node('scrub');
  vid.play = () => Promise.resolve();
  loaded(w, 12);
  let kept = 0;
  const press = (node, key, more) => node.onkeydown({ key, target: node, preventDefault() { kept++; }, ...more });
  assert.equal(stage.attrs['aria-label'], 'Play video');
  press(stage, ' ');
  assert.equal(stage.attrs['aria-label'], 'Pause video');
  press(stage, 'Enter');
  assert.equal(stage.attrs['aria-label'], 'Play video');
  press(scrub, 'ArrowRight'); assert.equal(vid.currentTime, 1);
  press(scrub, 'ArrowRight', { shiftKey: true }); assert.equal(vid.currentTime, 6);
  assert.equal(scrub.attrs['aria-valuetext'], '0:06 of 0:12');
  assert.equal(scrub.attrs['aria-valuenow'], '6'); assert.equal(scrub.attrs['aria-valuemax'], '12');
  press(scrub, 'ArrowLeft'); assert.equal(vid.currentTime, 5);
  press(scrub, 'End'); assert.equal(vid.currentTime, 12);
  press(scrub, 'Home'); assert.equal(vid.currentTime, 0);
  assert.equal(kept, 7, 'handled keys must not scroll the chat');
  press(scrub, 'Tab'); press(stage, 'Tab');
  assert.equal(kept, 7, 'other keys belong to the page');
});

test('F077: a cut can be muted and opened larger', () => {
  const page = html('review');
  assert.match(page, /<button type="button" class="k-vmute" id="muteBtn" aria-label="Mute">/);
  assert.match(page, /<button type="button" class="k-vexp" id="expandBtn" aria-label="Larger view">/);
  assert.doesNotMatch(page.match(/<div class="rv-stage" id="stage"[\s\S]*?<\/div>\s*<\/div>/)[0], /<button/, 'a button inside the play button');
  const hevc = cut('a1');
  hevc.versions[0].playback_url = 'https://media.kolbo.ai/proxy.mp4';
  const w = open({ asset: hevc, comments: [] });
  const vid = w.node('vid'), big = w.node('peek-video');
  vid.play = big.play = () => Promise.resolve();
  w.node('peek-strip').children = [];
  loaded(w, 12);
  w.click('muteBtn');
  assert.equal(vid.muted, true); assert.equal(w.node('muteBtn').attrs['aria-label'], 'Unmute');
  w.node('scrub').fire('pointerdown', { clientX: 50, pointerId: 1 });
  w.node('peek').hidden = true;
  w.click('expandBtn');
  assert.equal(w.node('peek').hidden, false, 'the larger view did not open');
  assert.equal(big.attrs.src, 'https://media.kolbo.ai/proxy.mp4');
  big.fire('loadedmetadata', {});
  assert.equal(big.currentTime, 6, 'it must open at the same moment');
  assert.equal(big.muted, true, 'and stay muted');
  assert.equal(w.node('stage').attrs['aria-label'], 'Play video', 'opening it must not play the small one');
  // A picture has no sound; pressing it opens the larger view.
  const pic = { ...cut('p1'), versions: [{ url: 'https://media.kolbo.ai/p1.png', media_type: 'image' }] };
  const p = open({ asset: pic, comments: [] });
  assert.equal(p.node('muteBtn').hidden, true); assert.equal(p.node('expandBtn').hidden, false);
  assert.equal(p.node('stage').attrs['aria-label'], 'Larger view');
  p.node('peek').hidden = true; p.node('peek-strip').children = [];
  p.click('stage');
  assert.equal(p.node('peek').hidden, false);
  assert.equal(p.node('stage').attrs['aria-label'], 'Larger view');
  assert.equal(p.node('peek-img').attrs.src, 'https://media.kolbo.ai/p1.png');
  const sound = open({ asset: { ...cut('s1'), versions: [{ url: 'https://media.kolbo.ai/s1.mp3', media_type: 'audio' }] }, comments: [] });
  assert.equal(sound.node('expandBtn').hidden, true);
});

test('F079: Range marks from where it was pressed to where the user goes', async () => {
  const w = open({ assets: [cut('a1'), cut('a2')] }, {
    create_review_comment: (a) => ({ structuredContent: { success: true, comment: { id: 'n1', body: a.body, time_start: a.time_start, time_end: a.time_end } } }) });
  await flush();
  loaded(w, 20);
  const at = (s) => w.node('scrub').fire('pointerdown', { clientX: s * 5, pointerId: 1 }); // 100px bar, 20 s
  const chip = () => w.node('tcBtn').textContent;
  const post = async () => { w.node('ta').value = 'Too long'; w.click('post'); await flush(); return calls(w, 'create_review_comment').at(-1).args; };
  at(2); w.click('rangeBtn');
  assert.equal(chip(), '@ 0:02-0:05');
  at(10);
  assert.equal(chip(), '@ 0:02-0:10', 'moving on did not move the end of the range');
  assert.deepEqual(await post(), { asset_id: 'a1', body: 'Too long', time_start: 2, time_end: 10 });
  assert.equal(chip(), '@ 0:10', 'the next note starts as a point again');
  // Going back before the start starts the range over, so the end is never before the start.
  w.click('rangeBtn'); at(4);
  assert.deepEqual(await post(), { asset_id: 'a1', body: 'Too long', time_start: 4, time_end: 7 });
  // At the very end there is no room for a range: a point.
  at(20); w.click('rangeBtn');
  assert.deepEqual(await post(), { asset_id: 'a1', body: 'Too long', time_start: 20 });
  // The range is part of the draft and stays with its cut.
  at(2); w.click('rangeBtn'); at(10); w.node('ta').value = 'Too long';
  const pick = (i) => clickOn(w, 'strip', { '[data-i]': { 'data-i': i } });
  pick(1); assert.equal(chip(), '@ 0:00');
  pick(0); assert.equal(chip(), '@ 0:02-0:10');
  assert.deepEqual(await post(), { asset_id: 'a1', body: 'Too long', time_start: 2, time_end: 10 });
});

test('F078: a long review list is paged, past the first page of the server too', async () => {
  const many = (from, to) => Array.from({ length: to - from }, (_, i) => cut('a' + (from + i)));
  const page = (n) => ({ success: true, assets: many((n - 1) * 20, Math.min(n * 20, 45)), pagination: { page: n, limit: 20, total: 45 } });
  let list = (a) => ({ structuredContent: page(a.page) });
  const w = open(page(1), { list_review_assets: (a) => list(a) });
  w.window.__onInput?.({ project_id: 'p1', status: 'needs_review' });
  const shown = () => [...w.html('strip').matchAll(/title="(a\d+)"/g)].map((m) => m[1]);
  w.window.__onResult({ structuredContent: { widget: 'review', ...page(1) } }); // a host may send the result again
  assert.deepEqual(shown(), ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'], 'every cut is drawn at once');
  assert.match(text(w.html('stripPager')), /1 \/ 6/);
  w.click('page-next'); w.click('page-next');
  assert.deepEqual(shown(), ['a16', 'a17', 'a18', 'a19']);
  assert.equal(calls(w, 'list_review_assets').length, 0);
  list = () => refused('Server is busy');
  w.click('page-next'); await flush();
  assert.equal(w.node('msg').textContent, 'Could not load more cuts: Server is busy');
  list = (a) => ({ structuredContent: page(a.page) });
  w.click('page-next'); await flush();
  assert.deepEqual(calls(w, 'list_review_assets').at(-1).args, { project_id: 'p1', status: 'needs_review', page: 2 });
  assert.deepEqual(shown(), ['a16', 'a17', 'a18', 'a19', 'a20', 'a21', 'a22', 'a23'], 'no cut may be skipped');
  // The chosen cut survives a second delivery of the first page.
  clickOn(w, 'strip', { '[data-i]': { 'data-i': 22 } });
  assert.equal(w.node('title').textContent, 'a22');
  w.window.__onResult({ structuredContent: { widget: 'review', ...page(1) } });
  assert.equal(w.node('title').textContent, 'a22');
  assert.equal(shown().length, 8);
  for (let i = 0; i < 9; i++) { w.click('page-next'); await flush(); }
  assert.deepEqual(shown(), ['a40', 'a41', 'a42', 'a43', 'a44']);
  assert.match(w.html('stripPager'), /id="page-next"[^>]* disabled/);
  assert.equal(calls(w, 'list_review_assets').at(-1).args.page, 3);
  assert.equal(open({ assets: many(0, 8) }).node('stripPager').hidden, true, 'one page needs no pager');
});

test('a note posted while the list is being read is neither lost nor shown twice', async () => {
  for (const listFirst of [true, false]) for (const listed of [true, false]) {
    const saved = { id: 'n1', body: 'Louder', time_start: 0 };
    let answerList, answerPost;
    const w = open({ asset: cut('a1'), comments: [{ id: 'n0', body: 'Old', resolved: true }] }, {
      list_review_comments: () => new Promise((done) => { answerList = () => done({ structuredContent: { success: true, comments: [{ id: 'n0', body: 'Old', resolved: true }, ...(listed ? [{ ...saved }] : [])] } }); }),
      create_review_comment: () => new Promise((done) => { answerPost = () => done({ structuredContent: { success: true, comment: { ...saved } } }); }),
    });
    await flush();
    w.node('ta').value = 'Louder';
    w.click('post'); await flush();
    w.click('agentBtn'); await flush();
    for (const answer of listFirst ? [answerList, answerPost] : [answerPost, answerList]) { answer(); await flush(); }
    const label = `list first ${listFirst}, note in the list ${listed}`;
    assert.match(w.html('chips'), /1 open note</, label);
    assert.equal(w.html('list').split('Louder').length, 2, label);
  }
});

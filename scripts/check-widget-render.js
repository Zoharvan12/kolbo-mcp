#!/usr/bin/env node
/**
 * check-widget-render.js
 *
 * The widget UIs are browser JS carried inside template strings, so nothing in
 * the normal Node path ever parses or runs them — a broken escape or a broken
 * render path ships silently and only shows up as a dead card in claude.ai.
 *
 * This does two things:
 *   1. Parses every <script> block of every widget (syntax guard).
 *   2. Runs the generation widget against a tiny DOM stub and asserts the
 *      behaviours that regressed:
 *        - a prompts[] batch stays ONE grouped tile grid through completion,
 *          with each tile still captioned by the prompt that produced it;
 *        - an offscreen card does not call the status tool (or fetch media)
 *          until it scrolls into view;
 *        - a completed card reports the model and voice that ACTUALLY RAN,
 *          by clean name + icon/portrait — never a raw id ("google_tts",
 *          "he-IL-Chirp3-HD-…") and never the stale "Smart Select" guess the
 *          generating phase showed.
 *
 *   node scripts/check-widget-render.js
 */

const assert = require('assert');
const { widgetHtml, UI, listResult } = require('../src/apps');

{
  const result = listResult('{"sessions":[]}', {
    widget: 'list', title: 'Sessions', items: [], total: 0,
  });
  assert.ok(result.structuredContent && result.structuredContent.widget === 'list',
    'listResult must always ship structuredContent so Kolbo Code can leave Loading');
  assert.ok(result._meta, 'listResult must carry the list.html widget URI');
}

const blocks = (html) => html.split('<script>').slice(1).map((s) => s.split('</script>')[0]);

// ── 1. syntax guard ─────────────────────────────────────────────────────────
for (const uri of Object.values(UI)) {
  blocks(widgetHtml(uri)).forEach((src, i) => {
    try { new Function(src); }
    catch (e) { throw new Error(`${uri} script block ${i} does not parse: ${e.message}`); }
  });
}

// Generated and catalog media must preserve the complete frame. Square host
// cells are common even when the output is 3:4 or 16:9; cover crops heads,
// captions, and product edges. Small navigational thumbnails may still cover.
const generationHtml = widgetHtml(UI.generation);
const mediaGridHtml = widgetHtml(UI.mediaGrid);
assert.ok(/\.k-cell-fill\s*\{[^}]*object-fit:\s*contain/s.test(generationHtml),
  'generation batch media is cropped with object-fit: cover');
assert.ok(/\.k-media img, \.k-media video\s*\{[^}]*object-fit:\s*contain/s.test(generationHtml),
  'generation media tiles do not preserve the full frame');
// Pasting the bare id comes first; only a host that cannot do that gets a message, and only from
// an explicit Use (test/card-use.test.js).
assert.ok(/insertText\(String\(id\)\)/.test(mediaGridHtml) && /toChat\([^;]*item\.id/.test(mediaGridHtml),
  'media-grid Use must paste the item id, not send a prompt sentence');
assert.ok(/object-fit:contain;background:transparent/.test(mediaGridHtml),
  'in-place media grid video playback is cropped');

const listHtml = widgetHtml(UI.list);
assert.ok(/-webkit-line-clamp:\s*2/.test(listHtml),
  'list subtitles must clamp so a DNA description cannot blow the row open');
assert.ok(/insertText\(String\(id\)\)/.test(listHtml) && /toChat\(row, item\.id, item\.title, false\)/.test(listHtml),
  'list click must paste the item id, and never send a message');
assert.ok(/k-text-tools/.test(generationHtml), 'prompt toolbar class missing');
assert.ok(/data-act=.copy/.test(generationHtml), 'copy control missing');
assert.ok(/data-act=.expand/.test(generationHtml), 'expand control missing');
assert.ok(!/\.k-prompt\.k-clamped, \.k-caption\.k-clamped \{ cursor: pointer; \}/.test(generationHtml),
  'clamped prompt still uses pointer cursor / click-to-expand');

// ── 2. generation widget behaviour ──────────────────────────────────────────
function stubEl() {
  const e = {
    innerHTML: '', textContent: '', title: '', value: '', disabled: false,
    placeholder: '', style: { setProperty() {} }, attrs: {},
    scrollHeight: 0, clientHeight: 0, scrollWidth: 0, clientWidth: 0,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute(k, v) { e.attrs[k] = v; }, getAttribute: (k) => e.attrs[k] ?? null,
    removeAttribute(k) { delete e.attrs[k]; },
    on: {}, addEventListener(t, f) { (e.on[t] = e.on[t] || []).push(f); },
    removeEventListener(t, f) { e.on[t] = (e.on[t] || []).filter((x) => x !== f); },
    fire(t, ev) { (e.on[t] || []).slice().forEach((f) => f({ type: t, target: e, ...ev })); },
    focus() {}, pause() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ bottom: 0, left: 0, width: 100 }),
    querySelector: () => stubEl(), querySelectorAll: () => [],
    appendChild(child) { return child; },
  };
  e.parentNode = {
    insertBefore(node) { e._tools = node; return node; },
    removeChild(node) { if (e._tools === node) e._tools = null; return node; },
  };
  Object.defineProperty(e, 'nextSibling', { get() { return e._tools || null; } });
  return e;
}

// One isolated widget instance (its own DOM, timers, IntersectionObserver and
// recorded tool calls) so independent scenarios cannot leak state into each
// other — the widget script keeps module-level state per card.
const genSrc = blocks(widgetHtml(UI.generation)).slice(1).join('\n'); // skip the host bridge
function mountWidget(src = genSrc) {
  const ids = new Map();
  const calls = [];
  const links = [];
  const timers = [];
  let ioCallback = null;

  const document = {
    documentElement: { classList: { toggle() {} } },
    getElementById: (id) => (ids.has(id) || ids.set(id, stubEl()), ids.get(id)),
    querySelector: () => stubEl(),
    querySelectorAll: () => [],
    createElement: () => stubEl(),
    addEventListener() {},
    body: stubEl(),
  };
  const window = {
    IntersectionObserver: class { constructor(cb) { ioCallback = cb; } observe() {} disconnect() {} },
    kolbo: {
      ready: (f) => f(null),
      onToolResult(f) { window.__onResult = f; },
      onToolInput(f) { window.__onInput = f; }, onThemeChange() {},
      callTool(name, args) {
        calls.push({ name, args });
        if (typeof window.__status === 'function') return window.__status();
        return Promise.resolve({ content: [{ type: 'text', text: JSON.stringify(window.__status) }] });
      },
      sendMessage() {}, insertText() { return Promise.resolve(); },
      openLink(url) { links.push(url); },
      copyText() { return Promise.resolve(); },
      updateModelContext() {}, notifySize() {},
      requestDisplayMode: () => Promise.resolve({ mode: 'inline' }),
    },
  };

  new Function('window', 'document', 'setTimeout', 'clearTimeout', 'IntersectionObserver', src)(
    window, document,
    (fn, ms) => timers.push({ fn, ms: ms || 0 }),
    () => {},
    window.IntersectionObserver
  );

  return {
    calls,
    links,
    html: (id) => document.getElementById(id).innerHTML,
    node: (id) => document.getElementById(id),
    click: (id) => { const n = document.getElementById(id); if (n && n.onclick) n.onclick(); },
    deliver: (structuredContent) => window.__onResult({ structuredContent }),
    input: (name, args) => window.__onInput(args, { name }),
    status: (s) => { window.__status = s; },
    scrollIntoView: () => ioCallback([{ isIntersecting: true }]),
    // Only fire timers due within `maxMs` — the widget's own 8s never-observed
    // fallback must not stand in for a real scroll.
    drain(maxMs = 2000) {
      for (let i = 0; i < timers.length; i++) {
        if (timers[i].ms > maxMs) continue;
        timers.splice(i--, 1)[0].fn();
      }
    },
  };
}

const flush = () => new Promise((r) => setImmediate(r));

// Out of credits: the card leads with the recommended credit pack (the primary
// action, opening the pack tab), plans follow as the alternative, and the
// "See all plans" button keeps the card's tagged pricing link.
{
  const w = mountWidget(blocks(widgetHtml(UI.plans)).slice(1).join('\n'));
  const pack = { key: 'pack-s', name: 'Small pack', credits: 50, price: 5, covers_shortfall: true };
  w.deliver({
    widget: 'plans', reason: 'insufficient_credits', balance: 2, required: 8, shortfall: 6,
    plans: [{ key: 'plus', name: 'PLUS', interval: 'month', credits: 1000, price: 39 }],
    credit_packs: [pack, { key: 'pack-l', name: 'Large pack', credits: 500, price: 40 }],
    recommended_pack: pack,
    pricing_url: 'https://app.kolbo.ai/pricing?utm_content=plans',
    pack_url: 'https://app.kolbo.ai/pricing?category=one_time&utm_content=credit_pack',
  });
  const stage = w.html('stage');
  const lead = stage.indexOf('Small pack');
  assert.ok(lead > -1 && lead < stage.indexOf('PLUS'), 'out-of-credits card must lead with the recommended pack');
  assert.ok(stage.indexOf('Large pack') > stage.indexOf('PLUS'), 'other packs follow the plans');
  assert.equal(stage.split('Small pack').length, 2, 'recommended pack must be listed exactly once');
  assert.ok(/k-btn primary" data-open="pack"/.test(stage), 'recommended pack is not the primary action');
  assert.ok(!/k-btn primary" data-open="plan"/.test(stage), 'plans compete with the pack as primary actions');
  w.click('btn-pricing');
  assert.deepEqual(w.links, ['https://app.kolbo.ai/pricing?utm_content=plans']);
}

// Account balances must distinguish an actual zero from an unavailable field.
{
  const w = mountWidget(blocks(widgetHtml(UI.credits)).slice(1).join('\n'));
  w.deliver({ widget: 'credits', credits: { total: 12345.75, plan_credits: 0, credit_pack: 12345.75 } });
  assert.equal(w.node('total').textContent, '12,345.75');
  assert.equal(w.node('plan').textContent, '0');
  assert.equal(w.node('redemption').textContent, '\u2014');
  assert.equal(w.node('balance').hidden, false);
  assert.equal(w.node('loading').hidden, true);
  w.deliver({ widget: 'credits', credits: { total: 0 } });
  assert.equal(w.node('total').textContent, '0');
  w.deliver({});
  assert.equal(w.node('balance').hidden, true);
  assert.equal(w.node('error').hidden, false);
}

// Kolbo Review card: notes render from the preloaded payload (replies nested,
// resolved hidden under Open), and a posted note goes through
// create_review_comment with the player's timecode.
async function reviewCardPostsTimedNotes() {
  const w = mountWidget(blocks(widgetHtml(UI.review)).slice(1).join('\n'));
  const asset = { id: 'a1', name: 'Snow White', review_status: 'needs_review', current_version_index: 0,
    versions: [{ label: 'v1', url: 'https://media.kolbo.ai/x.mp4', media_type: 'video' }], open_url: 'https://app.kolbo.ai/review/asset/a1' };
  w.deliver({ widget: 'review', asset, comments: [
    { id: 'n1', body: 'Cut earlier', time_start: 2, author_kind: 'guest', guest_author: { name: 'Roy', role_label: 'Client' } },
    { id: 'n2', body: 'Agreed', parent_note_id: 'n1', author: { first_name: 'Zohar' } },
    { id: 'n3', body: 'Old typo', time_start: 5, resolved: true },
  ] });
  assert.equal(w.node('main').hidden, false, 'review card must leave loading');
  assert.match(w.html('list'), /Cut earlier/);
  assert.match(w.html('list'), /Agreed/, 'reply nests under its note');
  assert.doesNotMatch(w.html('list'), /Old typo/, 'Open filter hides resolved notes');
  assert.match(w.html('chips'), /1 open note</);
  w.click('openBtn');
  assert.deepEqual(w.links, ['https://app.kolbo.ai/review/asset/a1']);
  w.node('ta').value = 'Grill SFX too quiet';
  w.status({ success: true, comment: { id: 'n4', body: 'Grill SFX too quiet', time_start: 0 } });
  w.click('post');
  await new Promise((r) => setImmediate(r));
  const posted = w.calls.find((c) => c.name === 'create_review_comment');
  assert.ok(posted, 'Post note must call create_review_comment');
  assert.equal(posted.args.asset_id, 'a1');
  assert.equal(posted.args.body, 'Grill SFX too quiet');
  assert.equal(typeof posted.args.time_start, 'number');
  assert.match(w.html('list'), /Grill SFX too quiet/);
  // A failed notes load must not retry by itself: each retry is a host tool call (a new card).
  const w2 = mountWidget(blocks(widgetHtml(UI.review)).slice(1).join(String.fromCharCode(10)));
  w2.status(() => Promise.reject(new Error('boom')));
  w2.deliver({ widget: 'review', asset: { ...asset, id: 'a2' } });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.equal(w2.calls.filter((c) => c.name === 'list_review_comments').length, 1, 'failed notes load retried in a loop');
  // Scrubber drags: pointermove after pointerdown keeps seeking, stops after pointerup.
  const scrub = w.node('scrub'), vid = w.node('vid');
  w.node('vid').fire('loadedmetadata', {});
  vid.duration = 100; vid.fire('loadedmetadata', {});
  scrub.fire('pointerdown', { clientX: 10, pointerId: 1 });
  scrub.fire('pointermove', { clientX: 60 });
  assert.ok(Math.abs(vid.currentTime - 60) < 1, 'scrubber drag must seek while the pointer moves');
  scrub.fire('pointerup', {});
  scrub.fire('pointermove', { clientX: 20 });
  assert.ok(Math.abs(vid.currentTime - 60) < 1, 'scrubber must stop seeking after pointerup');
  // HEVC masters: the card plays the H.264 playback_url, keeps state when the host
  // resends the same result, and says so when a video track still cannot decode.
  const w3 = mountWidget(blocks(widgetHtml(UI.review)).slice(1).join(String.fromCharCode(10)));
  const hevc = { ...asset, id: 'a3', versions: [{ label: 'v1', url: 'https://media.kolbo.ai/master.mp4', playback_url: 'https://media.kolbo.ai/proxy.mp4', thumbnail_url: 'https://media.kolbo.ai/t.webp', media_type: 'video' }] };
  w3.status({ success: true, comments: [] });
  w3.deliver({ widget: 'review', asset: hevc, comments: [] });
  const v3 = w3.node('vid');
  assert.equal(v3.src, 'https://media.kolbo.ai/proxy.mp4', 'review card must play playback_url, not the HEVC master');
  assert.equal(v3.poster, 'https://media.kolbo.ai/t.webp', 'video must show its thumbnail while it loads');
  v3.attrs.src = v3.src; v3.duration = 42; v3.videoWidth = 1920; v3.fire('loadedmetadata', {});
  w3.deliver({ widget: 'review', asset: hevc, comments: [] });
  assert.match(w3.html('chips'), /0:42/, 'resending the same result reset the duration');
  v3.videoWidth = 0; v3.fire('loadedmetadata', {});
  assert.match(w3.node('msg').textContent, /cannot play in this browser/, 'undecodable video track must say so');
}

async function hostCompletionWinsOverPendingPoll() {
  const w = mountWidget();
  let finish;
  w.status(() => new Promise((resolve) => { finish = resolve; }));
  const submitted = { phase: 'generating', widget: 'generation', kind: 'video',
    tool: 'generate_elements', generation_id: 'pending-1' };
  w.deliver(submitted);
  w.scrollIntoView();
  w.drain();
  w.deliver({ ...submitted, prompt: 'updated prompt' });
  w.drain();
  assert.equal(w.calls.length, 1, 'updated host data created concurrent status requests');
  w.deliver({ ...submitted, phase: 'completed', urls: ['https://media.kolbo.ai/final.mp4'] });
  finish({ structuredContent: { state: 'completed', result: { urls: ['https://media.kolbo.ai/stale.mp4'] } } });
  await flush();
  assert.ok(w.html('stage').includes('final.mp4'), 'stale poll overwrote host completion');
  assert.ok(!w.html('stage').includes('stale.mp4'), 'stale result rendered');
}

// Runs for BOTH batch shapes: generate_image's prompts[] (image tiles) and
// generate_video_from_image's items[] (video tiles, one image_url per item).
// Same widget contract — generation_ids + prompts — so the grouping invariant
// must hold identically; a video batch that falls through to the scenes
// carousel is the same regression, just harder to notice.
async function batchStaysOneGrid({ kind, tool, ext }) {
  const PROMPTS = ['a red fox in snow', 'a blue whale at dusk', 'a green hill at noon'];
  const IDS = ['gen-1', 'gen-2', 'gen-3'];
  const URLS = IDS.map((id) => `https://media.kolbo.ai/${id}.${ext}`);

  const w = mountWidget();
  w.status({
    all_done: true,
    generations: IDS.map((id, i) => ({
      generation_id: id, state: 'completed', credits_used: 2,
      result: { urls: [URLS[i]] },
    })),
  });
  w.deliver({
    phase: 'generating', widget: 'generation', kind, tool,
    generation_id: IDS[0], poll_tool: 'get_generation_status',
    status_args: { generation_ids: IDS, wait: true },
    generation_ids: IDS, prompts: PROMPTS, count: IDS.length,
    model: 'nano-banana-2', model_name: 'Nano Banana 2',
  });

  // Offscreen: the card rendered its skeletons but must not have touched the network.
  w.drain();
  assert.strictEqual(w.calls.length, 0, `[${tool}] offscreen card polled before it was visible`);

  w.scrollIntoView();
  w.drain();
  assert.strictEqual(w.calls.length, 1, `[${tool}] visible card did not poll exactly once`);
  assert.deepStrictEqual(w.calls[0].args.generation_ids, IDS, `[${tool}] batch polled ids individually`);

  await flush();
  const stage = w.html('stage');
  assert.strictEqual(
    (stage.match(/k-gen-grid/g) || []).length, 1,
    `[${tool}] completed batch did not render as ONE grouped grid`
  );
  assert.ok(!/k-thumbs/.test(stage), `[${tool}] completed batch collapsed into the scenes carousel`);
  URLS.forEach((u) => assert.ok(stage.includes(u), `[${tool}] batch grid dropped ${u}`));
  PROMPTS.forEach((p) => assert.ok(stage.includes(p), `[${tool}] batch grid lost the caption "${p}"`));
  if (kind === 'video') assert.ok(/<video/.test(stage), `[${tool}] video batch rendered its tiles as images`);
  else assert.ok(/loading="lazy"/.test(stage), `[${tool}] batch tiles are not lazy-loaded`);
  // The finished batch is kind:'scenes' whatever it holds — the kind chip must
  // name the media actually generated (an image batch wore a "video" chip).
  const chips = w.html('chips');
  // The chip reads "4 images" (count + plural) since one chip carries both.
  assert.ok(new RegExp('\\b' + kind + 's?\\b').test(chips), `[${tool}] completed batch chip does not say ${kind}`);
  assert.ok(!/>Generations</.test(chips), `[${tool}] placeholder "Generations" rendered as a model chip`);
  if (kind === 'image') assert.ok(!/\bvideo\b/.test(chips), `[${tool}] completed image batch chip says video`);
}

// A finished prompts[] batch on a text host (Kolbo Code) arrives as ONE completed
// payload with items[] and no top-level urls — and that host's bridge rewrites
// kind from the tool name ('status' → 'image') before the iframe sees it. The
// card must still render the per-item grid, never "No output received".
function completedItemsRenderAsGrid() {
  const w = mountWidget();
  const URLS = ['https://media.kolbo.ai/a.png', 'https://media.kolbo.ai/b.png'];
  w.deliver({
    phase: 'completed', widget: 'generation', kind: 'image', tool: 'generate_image',
    generation_id: 'gen-a', urls: [], model: 'Generations',
    items: URLS.map((url, i) => ({ id: 'gen-' + i, state: 'completed', title: 'prompt ' + i, url })),
  });
  const stage = w.html('stage');
  assert.ok(!/k-error/.test(stage), 'completed batch with items[] painted an error card');
  assert.ok(/k-gen-grid/.test(stage), 'completed batch with items[] did not render the grid');
  URLS.forEach((u) => assert.ok(stage.includes(u), 'grid dropped ' + u));
}

// A batch whose tool call outlived its poll window comes back as a COMPLETED
// tool result whose items are still processing (Claude desktop over stdio).
// The card must go live: poll every id, and fill cells from the items[] the
// status response carries in structuredContent (there is no generations[] there).
async function timedOutStatusGridGoesLive() {
  const IDS = ['gen-x', 'gen-y', 'gen-z'];
  const URLS = IDS.map((id) => `https://media.kolbo.ai/${id}.png`);
  const w = mountWidget();
  w.status({
    phase: 'completed', widget: 'generation', kind: 'status', tool: 'get_generation_status',
    items: IDS.map((id, i) => ({ id, state: 'completed', url: URLS[i], urls: [URLS[i]], credits_used: 1 })),
  });
  w.deliver({
    phase: 'completed', widget: 'generation', kind: 'status', tool: 'generate_image_edit',
    generation_id: IDS[0], model: 'nano-banana-2', model_name: 'Nano Banana 2',
    items: IDS.map((id, i) => ({ id, state: 'processing', title: 'edit ' + i })),
  });
  w.scrollIntoView();
  w.drain();
  assert.strictEqual(w.calls.length, 1, 'timed-out status grid did not poll');
  assert.deepStrictEqual(w.calls[0].args.generation_ids, IDS, 'timed-out status grid did not poll every id');
  await flush();
  const stage = w.html('stage');
  URLS.forEach((u) => assert.ok(stage.includes(u), 'live status grid did not fill ' + u));
  assert.ok(!/k-error/.test(stage), 'live status grid painted an error');
}

// Paging: the server ships page_tool + next_args (its own paging arg names);
// the pager's Next must call exactly that, append the page, and take the NEXT
// next_args from the response. Every grid used to render a control that did
// nothing because only list_media said how to page.
const gridSrc = blocks(widgetHtml(UI.mediaGrid)).slice(1).join('\n');
const listSrc = blocks(widgetHtml(UI.list)).slice(1).join('\n');
async function pagerFollowsNextArgs() {
  const w = mountWidget(gridSrc);
  w.status({ widget: 'media-grid', items: [{ id: 'v3', title: 'Third voice', media_type: 'audio' }], next_args: undefined });
  w.deliver({
    widget: 'media-grid', title: 'Voices', total: 3, page_tool: 'list_voices', next_args: { language: 'he', page: 2, limit: 2 },
    items: [{ id: 'v1', title: 'First voice', media_type: 'audio' }, { id: 'v2', title: 'Second voice', media_type: 'audio' }],
  });
  assert.ok(/id="page-next"/.test(w.html('stage')), 'grid with next_args did not render a pager');
  assert.ok(!/id="page-next"[^>]*disabled/.test(w.html('stage')), 'grid with next_args disabled its Next control');
  w.click('page-next');
  await flush();
  assert.strictEqual(w.calls.length, 1, 'Next did not call the page tool');
  assert.strictEqual(w.calls[0].name, 'list_voices', 'Next called the wrong tool');
  assert.deepStrictEqual(w.calls[0].args, { language: 'he', page: 2, limit: 2 }, 'Next did not send the server-supplied next_args');
  await flush();
  assert.ok(w.html('stage').includes('Third voice'), 'Next did not append the page');
  assert.ok(!/id="page-next"/.test(w.html('stage')), 'exhausted grid still offers a Next control');

  // No page_tool → no dead control, ever.
  const w2 = mountWidget(gridSrc);
  w2.deliver({ widget: 'media-grid', title: 'Moodboards', total: 9, items: [{ id: 'm1', title: 'One', media_type: 'image' }] });
  assert.ok(!/id="page-next"/.test(w2.html('stage')), 'grid without page_tool rendered a dead pager');

  // A page bigger than the tile page renders a pager with NO server call —
  // Back/Next walk what is already loaded.
  const w3 = mountWidget(gridSrc);
  w3.deliver({
    widget: 'media-grid', title: 'Library', total: 20,
    items: Array.from({ length: 20 }, (_, i) => ({ id: 'm' + i, title: 'Item ' + i, media_type: 'image', thumbnail: 'https://media.kolbo.ai/' + i + '.png' })),
  });
  assert.ok(/k-dot on/.test(w3.html('stage')), 'multi-page grid did not render page dots');
  assert.strictEqual((w3.html('stage').match(/class="k-tile"/g) || []).length, 12, 'grid page is not one screenful of tiles');
  w3.click('page-next');
  assert.strictEqual(w3.calls.length, 0, 'walking loaded pages hit the network');
  assert.ok(w3.html('stage').includes('Item 15'), 'Next did not advance to the second page');

  const l = mountWidget(listSrc);
  l.status({ widget: 'list', items: [{ id: 'p3', title: 'Third project' }], next_args: undefined });
  l.deliver({ widget: 'list', title: 'Projects', total: 3, page_tool: 'list_projects', next_args: { page: 2, limit: 2 },
    items: [{ id: 'p1', title: 'First project' }, { id: 'p2', title: 'Second project' }] });
  assert.ok(/id="page-next"/.test(l.html('stage')), 'list with next_args did not render a pager');
  l.click('page-next');
  await flush();
  assert.deepStrictEqual(l.calls[0] && l.calls[0].args, { page: 2, limit: 2 }, 'list Next did not send next_args');
  await flush();
  assert.ok(l.html('stage').includes('Third project'), 'list Next did not append the page');
}

// ChatGPT (OpenAI Apps SDK) host: no JSON-RPC. Input/output/theme arrive as
// window.openai globals + an 'openai:set_globals' event. The bridge must seed
// the pre-render card from toolInput at once (prompt + settings) and render
// the result when toolOutput lands — the card used to sit on "Preparing".
const fullGenSrc = blocks(widgetHtml(UI.generation)).join('\n'); // WITH the host bridge
async function chatgptHostSeedsAndRenders() {
  const ids = new Map();
  const listeners = {};
  const oa = {
    theme: 'dark', displayMode: 'inline',
    toolInput: { prompt: 'a red apple on a white table', model: 'flux-schnell', aspect_ratio: '1:1' },
    toolOutput: undefined, toolResponseMetadata: undefined,
    callTool: async () => ({ structuredContent: { state: 'processing' }, content: [] }),
  };
  const document = {
    documentElement: { classList: { toggle() {}, add() {}, remove() {} }, scrollHeight: 300, scrollWidth: 600, setAttribute() {}, removeAttribute() {} },
    getElementById: (id) => (ids.has(id) || ids.set(id, stubEl()), ids.get(id)),
    querySelector: () => stubEl(), querySelectorAll: () => [],
    createElement: () => stubEl(), addEventListener() {}, body: stubEl(),
  };
  const window = {
    openai: undefined,
    parent: { postMessage() {} },
    screen: { availHeight: 900 },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent(ev) { (listeners[ev.type] || []).forEach((f) => f(ev)); return true; },
    MutationObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { constructor(cb) { setImmediate(() => cb([{ isIntersecting: true }])); } observe() {} disconnect() {} },
    navigator: {},
  };
  new Function('window', 'document', 'navigator', 'setTimeout', 'clearTimeout', 'IntersectionObserver', 'MutationObserver', fullGenSrc)(
    window, document, {}, (fn) => setImmediate(fn), () => {}, window.IntersectionObserver, window.MutationObserver
  );
  await flush();
  assert.ok(document.getElementById('stage').innerHTML.includes('k-skel'),
    'card must paint a loading shell before any host data arrives');
  window.openai = oa;
  window.dispatchEvent({ type: 'openai:set_globals', detail: { globals: { toolInput: oa.toolInput } } });
  assert.ok(document.getElementById('prompt').innerHTML.includes('a red apple on a white table'),
    'ChatGPT host: pre-render card did not show the prompt from window.openai.toolInput');
  oa.toolOutput = {
    phase: 'completed', widget: 'generation', kind: 'image', tool: 'generate_image',
    generation_id: 'oa-1', urls: ['https://media.kolbo.ai/oa-1.png'], model: 'flux-schnell', model_name: 'Flux Schnell', prompt: 'a red apple on a white table',
  };
  oa.toolResponseMetadata = { 'kolbo/tool': 'generate_image' };
  window.dispatchEvent({ type: 'openai:set_globals', detail: { globals: { toolOutput: oa.toolOutput } } });
  await flush();
  assert.ok(document.getElementById('stage').innerHTML.includes('https://media.kolbo.ai/oa-1.png'),
    'ChatGPT host: result published via openai:set_globals did not render');
  assert.strictEqual(document.getElementById('tool-title').textContent, 'Image Generation',
    'ChatGPT host: tool name from kolbo/tool meta did not set the card title');
  // Hosts can mutate the existing payload, or replace the global object.
  oa.toolOutput.urls = ['https://media.kolbo.ai/oa-2.png'];
  window.openai = { ...oa };
  window.dispatchEvent({ type: 'openai:set_globals', detail: { globals: { toolOutput: oa.toolOutput } } });
  assert.ok(document.getElementById('stage').innerHTML.includes('oa-2.png'),
    'later tool output was ignored');
  let deliveries = 0;
  window.kolbo.onToolResult(() => { deliveries++; });
  assert.equal(deliveries, 1, 'late subscribers must receive the latest result');
  window.dispatchEvent({ type: 'openai:set_globals', detail: { globals: { theme: 'light' } } });
  assert.equal(deliveries, 1, 'theme changes must not replay an unchanged result');
  // JSON-RPC results can also arrive before a widget subscribes.
  const early = { structuredContent: { phase: 'completed', widget: 'generation', kind: 'image', urls: ['https://media.kolbo.ai/early.png'] } };
  window.dispatchEvent({ type: 'message', source: window.parent, data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: early } });
  let replay;
  window.kolbo.onToolResult((result) => { replay = result; });
  assert.strictEqual(replay, early, 'MCP Apps result was not retained for late subscribers');
  window.openai.toolOutput = null;
  window.openai.toolResponseMetadata = { call_tool_result: {
    isError: true, content: [{ type: 'text', text: 'Request failed: unavailable' }],
  } };
  window.dispatchEvent({ type: 'openai:set_globals' });
  assert.ok(document.getElementById('stage').innerHTML.includes('Request failed'),
    'text-only error in OpenAI result metadata was dropped');
}

// A speech card submitted with NO model shows "Smart Select" while generating —
// the only honest answer at submit time. The completed status names the model
// that actually ran (raw `google_tts`) and the voice (raw `he-IL-Chirp3-HD-…`),
// both enriched server-side with the catalog's display name + icon/portrait.
// The finished card must show THOSE, and must never leak a raw id or keep the
// stale guess. Regression guard for the v1.58 speech-card audit.
async function completedCardNamesWhatActuallyRan() {
  const MP3 = 'https://media.kolbo.ai/speech-1.mp3';
  const ICON = 'https://cdn.kolbo.ai/models_icons/google-gemini-icon.svg';
  const PORTRAIT = 'https://media.kolbo.ai/voice-portrait.webp';
  const RAW_MODEL = 'google_tts';
  const RAW_VOICE = 'he-IL-Chirp3-HD-Rasalgethi';

  const w = mountWidget();
  w.status({
    state: 'completed',
    result: {
      urls: [MP3],
      model: RAW_MODEL, model_name: 'Google TTS', model_icon: ICON,
      voice: RAW_VOICE, voice_name: 'Or', voice_thumbnail: PORTRAIT,
    },
  });
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'audio', tool: 'generate_speech',
    generation_id: 'gen-speech', poll_tool: 'get_generation_status',
    status_args: { generation_id: 'gen-speech', wait: true },
    // No model was passed by the caller — the pre-completion guess.
    model: 'Smart Select', model_name: 'Smart Select', model_icon: null,
    prompt: 'Shalom', settings: { voice: RAW_VOICE },
  });

  const generatingChips = w.html('chips');
  assert.ok(generatingChips.includes('Smart Select'), 'generating card lost its model chip');

  w.scrollIntoView();
  w.drain();
  await flush();

  const chips = w.html('chips');
  assert.ok(chips.includes('Google TTS'), 'completed card did not show the model that actually ran');
  assert.ok(chips.includes(ICON), 'completed model chip has no icon');
  assert.ok(!chips.includes(RAW_MODEL), `completed card still shows the raw model id "${RAW_MODEL}"`);
  assert.ok(!chips.includes('Smart Select'), 'completed card kept the stale "Smart Select" chip');
  assert.ok(chips.includes('Or'), 'completed card did not show the voice display name');
  assert.ok(chips.includes(PORTRAIT), 'completed card did not show the voice thumbnail');
  assert.ok(!chips.includes(RAW_VOICE), `completed card still shows the raw voice id "${RAW_VOICE}"`);

  const stage = w.html('stage');
  assert.ok(stage.includes(MP3), 'completed speech card dropped its audio url');
  assert.ok(!stage.includes(RAW_MODEL), `audio row still shows the raw model id "${RAW_MODEL}"`);
  assert.ok(stage.includes('Google TTS'), 'audio row did not show the clean model name');
}

// A finished music card shows each track's own cover and title, and the audio a
// cover/extend was built from. The status tool used to drop tracks and title, and
// its tool name overwrote the card's, so rows read "Generations — Track 1".
async function musicCardShowsCoversAndSource() {
  const COVERS = ['https://musicfile.kie.ai/one.jpeg', 'https://musicfile.kie.ai/two.jpeg'];
  const SOURCE = 'https://media.kolbo.ai/uploads/source.mp3';
  const w = mountWidget();
  w.status({
    state: 'completed',
    result: {
      tool: 'get_generation_status', model: 'suno-v6', model_name: 'Suno v6',
      urls: ['https://media.kolbo.ai/a.mp3', 'https://media.kolbo.ai/b.mp3'],
      tracks: [{ title: 'Amore', thumbnail_url: COVERS[0] }, { title: 'Amore', thumbnail_url: COVERS[1] }],
      reference_audio: [SOURCE],
    },
  });
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'audio', tool: 'cover_music',
    generation_id: 'gen-cover', poll_tool: 'get_generation_status',
    status_args: { generation_id: 'gen-cover', wait: true },
    model: 'suno-v6', model_name: 'Suno v6', prompt: 'A lo-fi cover',
  });
  w.scrollIntoView();
  w.drain();
  await flush();

  const stage = w.html('stage');
  COVERS.forEach((u) => assert.ok(stage.includes(u), 'music row lost its cover art: ' + u));
  assert.ok(stage.includes('Amore'), 'music row lost its track title');
  assert.ok(!stage.includes('Generations'), 'music row used the status tool label as its title');
  const chips = w.html('chips');
  assert.ok(chips.includes(SOURCE), 'cover card did not show its source audio');
  assert.ok(chips.includes('Source audio'), 'cover card did not label the source audio');
}

// The server half: uiCompleted whitelists keys, so tracks must survive it.
async function uiCompletedKeepsTracks() {
  const { uiCompleted } = require('../src/tools/_shared');
  const tracks = [{ title: 'Amore', thumbnail_url: 'https://musicfile.kie.ai/one.jpeg' }];
  const out = await uiCompleted({ tool: 'generate_music', kind: 'audio', client: {}, gen: {}, urls: ['https://media.kolbo.ai/a.mp3'], tracks }, '{}');
  assert.deepStrictEqual(out.structuredContent.tracks, tracks, 'uiCompleted dropped tracks');
}

// generate_speech settings are chips on BOTH cards. Submitted card: what the
// caller asked for. Finished card: what the API reports it APPLIED (status
// result voice_settings / output_format / ...), which beats the request. A WAV
// result plays in the <audio> player and downloads as the .wav master.
async function speechCardShowsItsSettings() {
  const WAV = 'https://media.kolbo.ai/speech-1.wav';
  const w = mountWidget();
  w.status({
    state: 'completed',
    result: {
      urls: [WAV], model: 'eleven_v4', model_name: 'ElevenLabs V4',
      voice_settings: { stability: 0.3, similarity_boost: 0.8, style: 0, use_speaker_boost: true },
      speaking_speed: 1.1, enforce_language: 'he', output_format: 'wav_44100',
      text_normalization: 'auto', audio_effect: 'small_room', audio_effect_strength: 0.6, seed: 42, eleven_model: 'eleven_v3',
    },
  });
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'audio', tool: 'generate_speech',
    generation_id: 'gen-tts', poll_tool: 'get_generation_status',
    status_args: { generation_id: 'gen-tts', wait: true },
    model: 'eleven_v4', model_name: 'ElevenLabs V4', prompt: 'Shalom',
    settings: { voice: 'Rachel', eleven_model: 'eleven_v4', turbo: true, speaking_speed: 1.1, stability: 0.5, similarity_boost: 0.8, output_format: 'mp3_44100_192', audio_effect: 'radio' },
  });
  let chips = w.html('chips');
  for (const want of ['Rachel', 'ElevenLabs V4', 'Turbo', 'Speed 1.1', 'Stability 0.5', 'Similarity 0.8', 'Language Auto', 'MP3 192', 'Radio', 'Model V4']) {
    assert.ok(chips.includes(want), `submitted speech card is missing the "${want}" chip`);
  }
  assert.ok(!chips.includes('Seed'), 'submitted speech card invented a seed chip');

  w.scrollIntoView();
  w.drain();
  await flush();
  chips = w.html('chips');
  for (const want of ['Turbo', 'Speed 1.1', 'Stability 0.3', 'Similarity 0.8', 'Language HE', 'WAV', 'Small room 60%', 'Seed 42', 'Model V3']) {
    assert.ok(chips.includes(want), `completed speech card is missing the "${want}" chip`);
  }
  assert.ok(!chips.includes('Stability 0.5') && !chips.includes('MP3 192') && !chips.includes('Radio') && !chips.includes('Model V4'),
    'completed speech card kept the submitted values over what the API applied');
  const stage = w.html('stage');
  assert.ok(/<audio class="k-audio-player" src="https:\/\/media\.kolbo\.ai\/speech-1\.wav"/.test(stage), 'WAV result did not render in the audio player');
  assert.ok(stage.includes('data-audio-download="' + WAV + '"'), 'WAV download does not point at the .wav master');

  // The live poll reads get_generation_status structuredContent: `speech` there
  // is authoritative, null included (null enforce_language = auto-detect).
  const s = mountWidget();
  s.deliver({
    phase: 'completed', widget: 'generation', kind: 'audio', tool: 'get_generation_status', urls: [WAV],
    settings: { enforce_language: 'fr', stability: 0.9, eleven_model: 'eleven_v4' },
    speech: { eleven_model: 'eleven_multilingual_v2', stability: 0.4, similarity_boost: null, enforce_language: null, output_format: 'wav_44100', audio_effect: 'none', audio_effect_strength: null, seed: null, speaking_speed: null },
  });
  chips = s.html('chips');
  assert.ok(chips.includes('Stability 0.4') && chips.includes('Language Auto') && chips.includes('WAV') && chips.includes('Model V2'), 'speech payload chips did not render');
  assert.ok(!chips.includes('FR') && !chips.includes('Stability 0.9') && !chips.includes('Seed') && !chips.includes('None'),
    'speech payload did not win over the submitted settings');

  // Non-speech cards never grow speech chips.
  const i = mountWidget();
  i.deliver({ phase: 'completed', widget: 'generation', kind: 'image', tool: 'generate_image', urls: ['https://media.kolbo.ai/a.png'], settings: { seed: 7 } });
  assert.ok(!i.html('chips').includes('Language'), 'image card rendered speech chips');
}

function cardShowsEveryReferenceImage() {
  const refs = [
    'https://media.kolbo.ai/first.png',
    'https://media.kolbo.ai/middle.png',
    'https://media.kolbo.ai/last.png',
  ];
  const w = mountWidget();
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'video',
    tool: 'generate_elements', generation_id: 'gen-refs',
    poll_tool: 'get_generation_status', reference_images: refs,
  });
  const chips = w.html('chips');
  refs.forEach((url, i) => {
    assert.ok(chips.includes(url), `reference thumbnail ${i + 1} was dropped`);
    assert.ok(chips.includes(`Reference image ${i + 1} of ${refs.length}`), `reference thumbnail ${i + 1} lost its position label`);
  });
  assert.strictEqual((chips.match(/k-ref-thumb/g) || []).length, refs.length, 'widget did not render one thumbnail per reference image');

  // Many references: one line of thumbnails ending in "+N", every one still previewable.
  const many = Array.from({ length: 21 }, (_, i) => `https://media.kolbo.ai/many-${i}.png`);
  const crowd = mountWidget();
  crowd.deliver({
    phase: 'generating', widget: 'generation', kind: 'video',
    tool: 'generate_elements', generation_id: 'gen-many-refs',
    poll_tool: 'get_generation_status', reference_images: many,
  });
  const strip = crowd.html('chips');
  assert.strictEqual((strip.match(/k-ref-thumb/g) || []).length, 7, 'reference strip is not capped');
  assert.ok(strip.includes('>+14</button>'), 'reference strip lost its +N tile');
  many.forEach(url => assert.ok(strip.includes(`data-peek="${url}"`), 'collapsed reference left the preview'));

  const legacy = mountWidget();
  legacy.deliver({
    phase: 'generating', widget: 'generation', kind: 'image',
    tool: 'generate_image', generation_id: 'gen-legacy-ref',
    poll_tool: 'get_generation_status', reference_image: refs[0],
  });
  assert.ok(legacy.html('chips').includes(refs[0]), 'legacy reference_image fallback stopped rendering');
}

// The host mounts the iframe when the tool is CALLED and the result can be a
// minute away (an edit re-hosts every local file before it submits). That whole
// window used to render prompt + grey skeleton and nothing else, so the user
// could not see WHICH source images / DNAs the call actually went out with.
function preRenderShowsTheInputRefs() {
  const w = mountWidget();
  w.input('generate_image_edit', {
    prompt: 'composite the icon into the scene',
    model: 'nano-banana-2',
    source_images: ['https://media.kolbo.ai/scene.png', 'https://media.kolbo.ai/icon.png'],
    reference_videos: ['https://media.kolbo.ai/move.mp4'],
    visual_dna_ids: ['68e1f0c0c0de1a0001a1b2c3', '68e1f0c0c0de1a0001a1b2c4'],
    resolution: '2K',
  });
  const chips = w.html('chips');
  assert.ok(chips.includes('https://media.kolbo.ai/scene.png'), 'Preparing card dropped the first source image');
  assert.ok(chips.includes('https://media.kolbo.ai/icon.png'), 'Preparing card dropped the second source image');
  assert.ok(chips.includes('https://media.kolbo.ai/move.mp4'), 'Preparing card dropped the reference video');
  assert.ok(chips.includes('2 Visual DNA'), 'Preparing card dropped the Visual DNA count');
  assert.ok(chips.includes('2K'), 'Preparing card dropped the resolution');
  // Names are resolved server-side; the raw identifier the caller passed must
  // never reach the card.
  assert.ok(!chips.includes('nano-banana-2'), 'Preparing card printed the raw model identifier');

  // Local paths are not loadable from the iframe sandbox — never emit them.
  const local = mountWidget();
  local.input('generate_lipsync', { source: 'C:\Users\Zohar\clip.mp4', audio: 'https://media.kolbo.ai/vo.mp3' });
  assert.ok(!local.html('chips').includes('clip.mp4'), 'Preparing card tried to load an absolute local path');
  assert.ok(local.html('chips').includes('audio ref'), 'Preparing card dropped the audio reference');

  // The result still wins: its resolved payload overwrites the input guess.
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'image', tool: 'generate_image_edit',
    generation_id: 'gen-pre', poll_tool: 'get_generation_status',
    model: 'nano-banana-2', model_name: 'Nano Banana 2',
    reference_images: ['https://media.kolbo.ai/scene.png'],
    visual_dnas: [{ id: '68e1f0c0c0de1a0001a1b2c3', name: 'Kobi' }],
  });
  assert.ok(w.html('chips').includes('Nano Banana 2'), 'result payload did not replace the pre-render chips');
  assert.ok(w.html('chips').includes('Kobi'), 'resolved DNA name did not replace the pre-render count chip');
}

async function videoEditKeepsSourceThroughPolling() {
  const { registerGenerateTools } = require('../src/tools/generate');
  let edit;
  registerGenerateTools({ tool(name, ...args) { if (name === 'video_tools') edit = args.at(-1); } }, {
    async get() { return { models: [] }; },
    async post() { return { generation_id: 'edit-source' }; },
  }, { apps: true, remote: true });
  const args = { operation: 'upscale', video_url: 'https://media.kolbo.ai/source.mp4',
    mask_video_url: 'https://media.kolbo.ai/mask.mp4' };
  const w = mountWidget();
  w.input('video_tools', args);
  const check = () => {
    const chips = w.html('chips');
    for (const url of [args.video_url, args.mask_video_url]) {
      assert.ok(chips.includes(url), 'edit card lost a video reference');
      assert.ok(chips.includes('data-peek="' + url + '" data-peek-kind="video"'), 'video reference cannot open in the player');
    }
    assert.strictEqual((chips.match(/<video /g) || []).length, 2);
  };
  check();
  w.status({ state: 'completed', result: { urls: ['https://media.kolbo.ai/edited.mp4'] } });
  w.deliver((await edit(args)).structuredContent);
  check();
  w.scrollIntoView();
  w.drain();
  await flush();
  check();
  assert.ok(w.html('stage').includes('https://media.kolbo.ai/edited.mp4'), 'edited output did not render');
}

function stopNeedsASecondClick() {
  const w = mountWidget();
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'image',
    tool: 'generate_image', generation_id: 'gen-stop',
    poll_tool: 'get_generation_status',
  });
  const cancelled = () => w.calls.filter((c) => c.name === 'cancel_generation').length;
  const before = cancelled();
  w.node('stop-btn').onclick();
  assert.strictEqual(cancelled(), before, 'first Stop click cancelled without confirmation');
  assert.ok(/Stop this generation/.test(w.html('actions')), 'confirm prompt missing');
  w.node('stop-keep').onclick();
  assert.ok(!/Stop this generation/.test(w.html('actions')), 'Keep did not dismiss the confirm row');
  assert.strictEqual(cancelled(), before, 'Keep cancelled the generation');
  w.node('stop-btn').onclick();
  w.node('stop-btn').onclick();
  assert.ok(cancelled() > before, 'confirm Stop did not cancel');
}

function promptToolsStayOffTheText() {
  const w = mountWidget();
  const prompt = w.node('prompt');
  prompt.scrollHeight = 80;
  prompt.clientHeight = 32;
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'image',
    tool: 'generate_image', generation_id: 'gen-prompt',
    poll_tool: 'get_generation_status',
    prompt: 'a long cinematic prompt about a red fox walking through snow at dusk',
  });
  assert.strictEqual(prompt.onclick, null, 'prompt text still toggles expand on click');
  assert.ok(prompt._tools, 'prompt toolbar was not inserted');
  assert.ok(/Copy/.test(prompt._tools.innerHTML), 'copy button missing');
  assert.ok(/Expand/.test(prompt._tools.innerHTML), 'expand button missing on overflowing prompt');

  const short = mountWidget();
  short.deliver({
    phase: 'generating', widget: 'generation', kind: 'image',
    tool: 'generate_image', generation_id: 'gen-short',
    poll_tool: 'get_generation_status',
    prompt: 'short',
  });
  assert.strictEqual(short.node('prompt').onclick, null, 'short prompt is still click-to-toggle');
  assert.ok(/Copy/.test(short.node('prompt')._tools.innerHTML), 'copy button missing on short prompt');
  assert.ok(!/Expand/.test(short.node('prompt')._tools.innerHTML), 'expand button shown when text does not overflow');
}

function generatingCardShowsNamedChipsAndPeek() {
  const thumb = 'https://media.kolbo.ai/rock.jpg';
  const ref = 'https://media.kolbo.ai/ref.png';
  const w = mountWidget();
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'image',
    tool: 'generate_image', generation_id: 'gen-chips',
    model: 'gpt-image-2', model_name: 'GPT Image 2',
    model_icon: 'https://cdn.kolbo.ai/models_icons/chatgpt-icon.svg',
    settings: { preset_id: 'bible-1', preset_name: 'Character Bible', preset_thumbnail: thumb, visual_dna_ids: ['dna_rock'] },
    visual_dnas: [{ id: 'dna_rock', name: 'Rock Lead', thumbnail: thumb }],
    reference_images: [ref],
  });
  const chips = w.html('chips');
  assert.ok(chips.includes('Character Bible'), 'preset chip did not show the preset name');
  assert.ok(chips.includes('k-template-thumb') && chips.includes('>Template<'), 'template must have a dedicated preview section');
  assert.ok(chips.includes('>References<'), 'references must have their own visible section');
  assert.ok(!/k-chip"[^>]*>preset</.test(chips) || chips.includes('Character Bible'), 'preset chip still shows the bare word preset');
  assert.ok(chips.includes('Rock Lead'), 'DNA chip lost the DNA name');
  assert.ok(chips.includes(thumb), 'generating DNA chip has no thumbnail');
  assert.ok(chips.includes('data-peek'), 'reference / DNA thumbs are not clickable');
  const html = widgetHtml(UI.generation);
  assert.ok(html.includes('function openPeek'), 'generation widget has no in-card preview popup');
  const grid = widgetHtml(UI.mediaGrid);
  assert.ok(grid.includes('function openPeek') && grid.includes('data-peek'), 'media-grid tiles are not previewable');
  const list = widgetHtml(UI.list);
  assert.ok(list.includes('function openPeek') && list.includes('data-peek'), 'list thumbs are not previewable');
}

async function templateSurvivesStatusAndTimeout() {
  const refs = ['https://media.kolbo.ai/source.png', 'https://media.kolbo.ai/style.png'];
  const thumb = 'https://media.kolbo.ai/template.png';
  const w = mountWidget();
  w.status({ structuredContent: {
    state: 'completed', urls: ['https://media.kolbo.ai/result.png'],
    settings: { preset_id: 'sheet', preset_name: 'Character Sheet', preset_thumbnail: thumb },
  } });
  w.deliver({
    phase: 'generating', tool: 'generate_image_edit', kind: 'image', generation_id: 'template-poll',
    settings: { preset_id: 'sheet', preset_name: 'Character Sheet', preset_thumbnail: thumb, resolution: '2K' },
    reference_images: refs,
  });
  w.scrollIntoView();
  w.drain();
  await flush();
  assert.ok(w.html('chips').includes('k-template-thumb'), 'completion dropped template preview');
  assert.ok(w.html('chips').includes('2K'), 'template-only status settings erased output resolution');
  refs.forEach(url => assert.ok(w.html('chips').includes(url), 'completion dropped source reference'));

  const legacy = mountWidget();
  legacy.input('generate_image_edit', { source_images: refs, preset_id: 'sheet' });
  legacy.deliver({ state: 'processing', generation_id: 'template-timeout', _timed_out: true });
  assert.ok(legacy.html('chips').includes('>Template<'), 'timeout recovery dropped selected template');
  refs.forEach(url => assert.ok(legacy.html('chips').includes(url), 'timeout recovery dropped reference'));

  const audio = mountWidget();
  audio.deliver({ phase: 'generating', tool: 'generate_elements', kind: 'video', reference_audio: ['https://media.kolbo.ai/voice.mp3'] });
  assert.ok(audio.html('chips').includes('<audio controls'), 'audio reference has no usable player');
}

function mountList() {
  const ids = new Map();
  let readyFn = null;
  const document = {
    documentElement: { classList: { toggle() {} } },
    getElementById: (id) => (ids.has(id) || ids.set(id, stubEl()), ids.get(id)),
    querySelector: () => stubEl(),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const window = {
    kolbo: {
      ready(f) { readyFn = f; },
      onToolResult(f) { window.__onResult = f; },
      onToolInput() {}, onThemeChange() {},
      sendMessage() {}, insertText() { return Promise.resolve(); }, openLink() {}, notifySize() {},
    },
  };
  const src = blocks(widgetHtml(UI.list)).slice(1).join('\n');
  new Function('window', 'document', src)(window, document);
  return {
    title: () => document.getElementById('title').textContent,
    stage: () => document.getElementById('stage').innerHTML,
    deliver: (result) => window.__onResult(result),
    handshake: (result) => readyFn && readyFn({ toolInfo: { tool: { name: 'list_sessions' }, result } }),
  };
}

function listWidgetLeavesLoading() {
  const sessions = {
    sessions: [
      { session_id: 's1', name: 'Hero Sequence', types: ['video'], project_id: 'p1', updated_at: '2026-08-16T10:00:00Z' },
    ],
    pagination: null,
  };

  const fromText = mountList();
  fromText.deliver({ content: [{ type: 'text', text: JSON.stringify(sessions) }] });
  assert.ok(fromText.stage().includes('Hero Sequence'), 'list widget did not render sessions[] from content text');
  assert.ok(!fromText.stage().includes('Loading'), 'list widget stayed on Loading after sessions[] text');
  assert.strictEqual(fromText.title(), 'Sessions');

  const fromReady = mountList();
  fromReady.handshake({ structuredContent: { widget: 'list', title: 'Sessions (1)', items: [{ id: 's1', title: 'Hero Sequence', subtitle: 's1' }], total: 1 } });
  assert.ok(fromReady.stage().includes('Hero Sequence'), 'list widget did not boot from initialize hostContext');
  assert.ok(!fromReady.stage().includes('Loading'), 'list widget stayed on Loading after ready()');

  const gens = mountList();
  gens.deliver({ content: [{ type: 'text', text: JSON.stringify({
    session: { name: 'Clip A' },
    generations: [{ id: 'g1', prompt: 'wide shot of the harbor', status: 'completed', output_count: 2 }],
  }) }] });
  assert.ok(gens.stage().includes('wide shot of the harbor'), 'list widget did not render generations[] from content text');

  const empty = mountList();
  empty.deliver({ structuredContent: { widget: 'list', title: 'Sessions', items: [], total: 0 } });
  assert.ok(empty.stage().includes('Nothing here yet'), 'empty list did not show the empty state');

  const genHost = mountWidget();
  genHost.deliver(sessions);
  assert.ok(genHost.html('stage').includes('Hero Sequence'), 'generation fallback did not render sessions[] as a list');
}

async function openInKolboOpensTheSession() {
  const MP4 = 'https://media.kolbo.ai/clip.mp4';
  const SID = '64aaaaaaaaaaaaaaaaaaaaaa';
  const w = mountWidget();
  w.status({ state: 'completed', result: { urls: [MP4] } });
  w.deliver({
    phase: 'generating', widget: 'generation', kind: 'video',
    tool: 'generate_elements', generation_id: 'gen-el',
    poll_tool: 'get_generation_status',
    session_id: SID, project_id: 'proj-1',
    open_url: 'https://app.kolbo.ai/video-tools?session=' + SID + '&tool=image-to-video&mode=elements&project=proj-1',
  });
  w.scrollIntoView();
  w.drain();
  await flush();
  w.click('btn-open');
  assert.ok(w.links[0] && w.links[0].includes('session=' + SID),
    'Open in Kolbo lost the session after the status poll merged in');
  assert.ok(w.links[0].includes('mode=elements'), 'Open in Kolbo dropped the elements mode');

  const rebuilt = mountWidget();
  rebuilt.deliver({
    phase: 'completed', widget: 'generation', kind: 'video',
    tool: 'generate_elements', urls: [MP4], session_id: SID,
  });
  rebuilt.click('btn-open');
  assert.strictEqual(
    rebuilt.links[0],
    'https://app.kolbo.ai/video-tools?session=' + SID + '&tool=create-video&mode=elements',
    'Open in Kolbo did not rebuild the session URL from session_id'
  );

  const home = mountWidget();
  home.deliver({
    phase: 'completed', widget: 'generation', kind: 'video',
    tool: 'generate_elements', urls: [MP4],
  });
  home.click('btn-open');
  assert.strictEqual(home.links[0], 'https://app.kolbo.ai', 'missing session still falls back to the app home');
}

{
  const { buildOpenUrl } = require('../src/tools/_shared');
  const sid = '64bbbbbbbbbbbbbbbbbbbbbb';
  assert.ok(buildOpenUrl('generate_elements', { session_id: sid }).includes('mode=elements'),
    'elements Open in Kolbo URL is missing mode=elements');
  assert.ok(buildOpenUrl('get_generation_status', { session_id: sid, type: 'elements' }).includes('session=' + sid),
    'status poll cannot rebuild Open in Kolbo from SDK type');
  assert.equal(buildOpenUrl('generate_elements', {}), undefined);
}

(async () => {
  completedItemsRenderAsGrid();
  await timedOutStatusGridGoesLive();
  await pagerFollowsNextArgs();
  await chatgptHostSeedsAndRenders();
  await hostCompletionWinsOverPendingPoll();
  await reviewCardPostsTimedNotes();
  await batchStaysOneGrid({ kind: 'image', tool: 'generate_image', ext: 'png' });
  await batchStaysOneGrid({ kind: 'video', tool: 'generate_video_from_image', ext: 'mp4' });
  await completedCardNamesWhatActuallyRan();
  await musicCardShowsCoversAndSource();
  await uiCompletedKeepsTracks();
  await speechCardShowsItsSettings();
  cardShowsEveryReferenceImage();
  preRenderShowsTheInputRefs();
  await videoEditKeepsSourceThroughPolling();
  generatingCardShowsNamedChipsAndPeek();
  await templateSurvivesStatusAndTimeout();
  promptToolsStayOffTheText();
  stopNeedsASecondClick();
  listWidgetLeavesLoading();
  await openInKolboOpensTheSession();
  console.log('✓ widget scripts parse; image + image-to-video batches stay one grouped grid; offscreen cards stay idle; '
    + 'completed cards name the model + voice that actually ran; speech cards show their settings (API-applied wins) and play WAV; all reference images render; '
    + 'Preparing cards show the references + DNAs from the tool input; '
    + 'list widgets leave Loading from sessions[] / generations[] / hostContext; '
    + 'long prompts expand from a button, not a click on the text; '
    + 'Open in Kolbo deep-links the generation session');
})().catch((e) => { console.error(e); process.exit(1); });

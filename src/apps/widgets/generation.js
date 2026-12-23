'use strict';

const { widgetPage } = require('../html');

/**
 * Universal generation widget — used by every generate_ / edit_ tool.
 *
 * structuredContent contract (set by src/tools/*):
 * {
 *   phase: 'generating' | 'completed' | 'failed',
 *   kind: 'image' | 'video' | 'audio' | '3d' | 'scenes',
 *   tool: 'generate_image',            // originating MCP tool name
 *   generation_id, poll_tool,          // when phase === 'generating'
 *   status_args,                       // extra args for the poll tool (optional)

 *   model, model_icon, prompt, count,
 *   settings: { duration, resolution, aspect_ratio, quality, audio, voice, mode,
 *               enhance_prompt, web_search, visual_dna, moodboard, preset,
 *               preset_id, preset_name, cinematic },
 *   visual_dnas: [{ id, name, thumbnail }],
 *   reference_images,                  // all reference thumbnail URLs (optional)
 *   reference_image,                   // legacy single-thumbnail fallback
 *   urls, thumbnail_url, title, duration, credits_used,
 *   tracks: [{ title, duration, thumbnail_url, model }], // optional audio metadata by URL index
 *   scenes: [{ scene_number, title, image_urls, video_urls }],
 *   error,
 *   open_url                           // "Open in Kolbo" target (optional)
 * }
 */

const BODY = `
<style>
/* The canvas is as wide as the card in every shape. Capped in height, a portrait one shrank its width instead. */
.k-gen #stage > .k-gen-grid.n1, .k-gen #stage > .k-viewer { width: 100%; }
/* Media that fills the canvas gets the canvas's round corners. */
.k-gen #stage > .k-viewer { overflow: hidden; }
/* Two rows of portrait tiles must still fit the height a host gives a card. */
.k-gen .k-gen-grid:not(.n1) > div { max-height: 300px; }
/* A tile for a file with no picture: a player for a song, the cube for a 3D model. */
.k-cell-file { display: flex; align-items: center; justify-content: center; padding: 12px; color: #fff; }
.k-cell-file > svg { width: 32px; height: 32px; opacity: 0.7; }
.k-cell-file .k-wave-bars i:not(.on) { background: rgba(255, 255, 255, 0.28); }
.k-cell-file .k-wave-time { color: rgba(255, 255, 255, 0.8); }
@media (max-width: 520px) { .k-cell-file .k-wave-time, .k-cell-file .k-wave-bars i:nth-child(even) { display: none; } }
.k-thumbs .k-thumb { padding: 0; background: none; }
.k-thumbs .k-thumb:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; opacity: 1; }
/* Inside: the canvas and the tiles clip what stands out of them. */
.k-gen #stage img[role="button"]:focus-visible { outline: 3px solid var(--brand); outline-offset: -3px; }
</style>
<div class="k-card k-gen" id="card">
  <div class="k-head">
    <span class="k-logo" id="logo"></span>
    <span class="k-title" id="tool-title"></span>
    <span class="k-spacer"></span>
    <span class="k-chip" id="phase-chip" style="display:none"></span>
  </div>
  <div class="k-body">
    <div class="k-prompt" id="prompt" dir="auto"></div>
    <div class="k-chips" id="chips"></div>
    <div id="stage"></div>
    <div class="k-refused" id="refused"></div>
    <div class="k-prompt-row" id="prompt-row">
      <input class="k-input" id="action-input" dir="auto" placeholder="">
      <button class="k-btn primary" id="action-send">Send</button>
      <button class="k-btn ghost" id="action-cancel" aria-label="Cancel"></button>
    </div>
    <div class="k-actions" id="actions"></div>
  </div>
  <div class="k-footer">
    <span>Powered by <a href="#" id="kolbo-link">Kolbo.AI</a></span>
    <span class="k-credits" id="credits"></span>
  </div>
</div>
`;

const SCRIPT = `
var state = null;          // current structuredContent
var selected = 0;          // selected result index
var pollTimer = null;
var originTool = null;
var originArgs = {};

// Claim the card's first-paint height before any data arrives, so the thread
// does not grow as each card boots.
window.kolbo.notifySize();
el('logo').innerHTML = KOLBO_LOGO + '<span>Kolbo</span>';
el('action-cancel').innerHTML = ICONS.x;
el('kolbo-link').onclick = function (e) { e.preventDefault(); window.kolbo.openLink('https://app.kolbo.ai'); };

var TOOL_TITLES = {
  generate_image: 'Image Generation', generate_image_edit: 'Image Edit',
  generate_video: 'Video Generation', generate_video_from_image: 'Image to Video',
  generate_video_from_video: 'Video to Video', generate_elements: 'Elements Video',
  generate_first_last_frame: 'First–Last Frame', generate_lipsync: 'Lipsync',
  generate_music: 'Music Generation', extend_music: 'Music Extend', cover_music: 'Music Cover',
  edit_music_section: 'Music Edit', add_vocals: 'Add Vocals', add_instrumental: 'Add Instrumental',
  replace_music_section: 'Replace Section', export_music_wav: 'WAV Export', make_music_video: 'Music Video',
  generate_speech: 'Text to Speech',
  generate_sound: 'Sound Effect', change_voice: 'Voice Change', generate_3d: '3D Generation',
  generate_creative_director: 'Creative Director', image_tools: 'Image Tools', video_tools: 'Video Tools',
  get_generation_status: 'Generations'
};
var OPEN_ROUTES = {
  generate_image: { path: '/image-tools', tool: 'create-image' },
  generate_image_edit: { path: '/image-tools', tool: 'create-image' },
  image_tools: { path: '/image-tools', tool: 'canvas' },
  generate_video: { path: '/video-tools', tool: 'create-video' },
  generate_video_from_image: { path: '/video-tools', tool: 'create-video' },
  generate_elements: { path: '/video-tools', tool: 'create-video', mode: 'elements' },
  generate_first_last_frame: { path: '/video-tools', tool: 'create-video', mode: 'first-last' },
  generate_video_from_video: { path: '/video-tools', tool: 'video-to-video' },
  generate_lipsync: { path: '/video-tools', tool: 'lipsync' },
  generate_music: { path: '/audio-tools', tool: 'music-generator' },
  extend_music: { path: '/audio-tools', tool: 'music-generator' },
  cover_music: { path: '/audio-tools', tool: 'music-generator' },
  edit_music_section: { path: '/audio-tools', tool: 'music-generator' },
  add_vocals: { path: '/audio-tools', tool: 'music-generator' },
  add_instrumental: { path: '/audio-tools', tool: 'music-generator' },
  replace_music_section: { path: '/audio-tools', tool: 'music-generator' },
  export_music_wav: { path: '/audio-tools', tool: 'music-generator' },
  make_music_video: { path: '/audio-tools', tool: 'music-generator' },
  generate_speech: { path: '/audio-tools', tool: 'text-to-speech' },
  generate_sound: { path: '/audio-tools', tool: 'text-to-sound' },
  transcribe_audio: { path: '/audio-tools', tool: 'speech-to-text' },
  generate_creative_director: { path: '/creative-director' }
};
// The page of a tool, on one session of it when there is one.
function toolPage(route, sid) {
  var q = [sid && 'session=' + encodeURIComponent(sid), route.tool && 'tool=' + route.tool, route.mode && 'mode=' + route.mode];
  return 'https://app.kolbo.ai' + route.path + '?' + q.filter(Boolean).join('&');
}
function kolboUrl(sc) {
  if (sc && typeof sc.open_url === 'string' && sc.open_url) return sc.open_url;
  var sid = sc && (sc.session_id || sc.sessionId);
  var route = OPEN_ROUTES[(sc && sc.tool) || originTool];
  if (!route || !sid) return 'https://app.kolbo.ai';
  var url = toolPage(route, sid);
  var pid = sc && (sc.project_id || sc.projectId);
  if (pid) url += '&project=' + encodeURIComponent(pid);
  return url;
}

// One click, one request. Nothing on these buttons used to say that a click had worked, so
// people clicked again, and every message can start another paid generation. The button waits
// for the app's answer: two seconds more once it took the request, no longer if it refused.
// An app that never answers (some do not, for links) gets five seconds.
function once(b, act, sends) {
  if (!b) return;
  b.onclick = function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (b.disabled) return;
    b.disabled = true;
    var label = '';
    var timer = setTimeout(back, 5000);
    function back() {
      clearTimeout(timer);
      b.disabled = false;
      if (label) { b.innerHTML = label; b.style.minWidth = ''; }
    }
    Promise.resolve(act()).then(function () {
      if (!b.disabled) return;
      clearTimeout(timer);
      timer = setTimeout(back, 2000);
      if (!sends) return;
      label = b.innerHTML;
      // The same width, or the next button would slide under the second click.
      b.style.minWidth = b.offsetWidth + 'px';
      b.innerHTML = ICONS.check + ' Sent';
    }, back);
  };
}

// Open the exact session. A card that never learned its session (recovered from
// a text-only result) asks the server once before falling back to the app home.
function openInKolbo(sc) {
  var url = kolboUrl(sc);
  var gid = sc && (sc.generation_id || (sc.generation_ids && sc.generation_ids[0]));
  if (url !== 'https://app.kolbo.ai' || !gid || !window.kolbo.callTool) return window.kolbo.openLink(url);
  return window.kolbo.callTool('get_generation_status', { generation_id: gid }).then(function (r) {
    var st = structured(r) || {};
    if (st.open_url) sc.open_url = st.open_url;
    return st.open_url || kolboUrl(Object.assign({}, sc, { session_id: st.session_id, project_id: st.project_id }));
  }, function () { return url; }).then(function (u) { return window.kolbo.openLink(u); });
}

// Long text is clamped by CSS (.k-prompt 2 lines / .k-caption 1 line). Expand
// lives on a separate button so the text itself stays selectable.
function stripTools(node) {
  var prev = node && node.nextSibling;
  if (prev && prev.classList && prev.classList.contains('k-text-tools') && prev.parentNode) {
    prev.parentNode.removeChild(prev);
  }
}
function setPrompt(html, raw) {
  var node = el('prompt');
  if (!html) {
    node.innerHTML = '';
    node.style.display = 'none';
    stripTools(node);
    return;
  }
  node.innerHTML = html;
  node.style.display = '';
  makeExpandable(node, raw);
}
function makeExpandable(node, raw) {
  if (!node) return;
  node.classList.remove('k-clamped', 'expanded');
  node.onclick = null;
  node.removeAttribute('title');
  stripTools(node);
  var text = raw != null ? String(raw) : (node.innerText || node.textContent || '');
  if (!text || !node.parentNode) return;
  // Synchronous layout read — rAF would never fire in a hidden/backgrounded
  // iframe, leaving long prompts stuck without the expand affordance.
  var overflow = node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 2;
  // Hidden host iframes report zero dimensions. Long prompts still need an expand button.
  if (node.id === 'prompt' && text.length > 120) overflow = true;
  if (overflow) node.classList.add('k-clamped');
  var tools = document.createElement('div');
  tools.className = 'k-text-tools';
  tools.innerHTML =
    '<button type="button" class="k-text-btn" data-act="copy">' + ICONS.copy + ' Copy</button>' +
    (overflow ? '<button type="button" class="k-text-btn" data-act="expand">' + ICONS.chevronDown + ' Expand</button>' : '');
  node.parentNode.insertBefore(tools, node.nextSibling);
  var copyBtn = tools.querySelector('[data-act="copy"]');
  if (copyBtn) copyBtn.onclick = function (e) {
    e.preventDefault();
    e.stopPropagation();
    writeClipboard(text).then(function (ok) {
      copyBtn.innerHTML = ok ? (ICONS.check + ' Copied') : 'Could not copy';
      setTimeout(function () { copyBtn.innerHTML = ICONS.copy + ' Copy'; }, 1600);
    });
  };
  var exp = tools.querySelector('[data-act="expand"]');
  if (exp) exp.onclick = function (e) {
    e.preventDefault();
    e.stopPropagation();
    var on = node.classList.toggle('expanded');
    exp.innerHTML = on ? (ICONS.chevronUp + ' Collapse') : (ICONS.chevronDown + ' Expand');
    if (window.kolbo && window.kolbo.notifySize) window.kolbo.notifySize();
  };
}

function renderList(sc) {
  state = sc;
  el('tool-title').textContent = sc.title || 'List';
  setPrompt('');
  el('chips').innerHTML = '';
  el('credits').textContent = '';
  var items = sc.items || [];
  var total = sc.total != null ? sc.total : items.length;
  // A draft price is one row, not a list to count.
  setPhaseChip(sc.tool === 'video_tools' ? '' : total + (total === 1 ? ' item' : ' items'), false);
  if (!items.length) {
    el('stage').innerHTML = '<div class="k-empty">Nothing here yet</div>';
  } else {
    el('stage').innerHTML = items.slice(0, 40).map(function (item) {
      return '<div class="k-audio-row"><div class="k-audio-meta"><div class="k-audio-title" dir="auto">' +
        esc(item.title || 'Untitled') + '</div>' +
        (item.subtitle ? '<div class="k-audio-sub">' + esc(item.subtitle) + '</div>' : '') +
        '</div>' +
        (item.badge ? '<span class="k-chip" style="flex:none">' + esc(item.badge) + '</span>' : '') +
        '</div>';
    }).join('');
  }
  window.kolbo.notifySize();
}

function isListPayload(sc, toolName) {
  if (!sc && /^list_/.test(toolName || '')) return true;
  if (!sc) return false;
  if (sc.widget === 'list' || sc.widget === 'catalog' || sc.widget === 'media-grid') return sc.widget === 'list';
  return Array.isArray(sc.items) && !sc.phase && !sc.generation_id;
}

// The canvas takes the requested aspect ratio (clamped to 3:4 .. 16:9) so results
// fill it instead of floating in bands, and the card keeps one height throughout.
function setCanvasRatio(ar) {
  try {
    var m = /^(\\d+(?:\\.\\d+)?)\\s*[:/x]\\s*(\\d+(?:\\.\\d+)?)$/.exec(String(ar || '').trim());
    var stage = el('stage');
    if (!stage || !stage.style) return;
    if (!m || !(+m[1] > 0) || !(+m[2] > 0)) { stage.style.setProperty('--k-ar', ''); return; }
    var r = Math.min(16 / 9, Math.max(0.75, +m[1] / +m[2]));
    stage.style.setProperty('--k-ar', r.toFixed(4));
  } catch (e) {}
}
function boot(sc) {
  if (!sc) return;
  if (sc.widget === 'plans') return renderOutOfCredits(sc);
  setCanvasRatio(sc.settings && sc.settings.aspect_ratio);
  if (isListPayload(sc, sc.tool)) return renderList(sc);
  sc = liveFromStatus(sc);
  state = sc;
  el('tool-title').textContent = TOOL_TITLES[sc.tool] || 'Generation';
  setPrompt(sc.prompt ? promptHTML(sc.prompt, sc) : '', sc.prompt);
  renderChips(sc);
  el('refused').innerHTML = refusedHTML(sc);
  el('credits').textContent = sc.credits_used != null ? fmtCredits(sc.credits_used) : '';
  // Every legitimate completed payload sets phase:'completed' explicitly
  // (uiCompleted, completedFromPlain, the visual_dna character-sheet path) —
  // there is no real case where "no media yet" should render as a result.
  // A host that sends some OTHER phase string here (e.g. a host-side
  // pre-flight envelope built before the tool call even ran) used to fall
  // through straight to renderResult with no urls/scenes, rendering as a
  // broken/empty "completed" card — indistinguishable from a real failure —
  // for however long that phase lingered. Default anything unrecognized to
  // "still working" instead of assuming it's done.
  if (sc.phase === 'failed') renderError(sc.error || 'Generation failed');
  else if (sc.phase === 'completed' && isBatch(sc) && Array.isArray(sc.generations)) handleBatchStatus(sc, { all_done: true, generations: sc.generations });
  else if (sc.phase === 'completed') renderResult(sc);
  else renderGenerating(sc);
  window.kolbo.notifySize();
}

// model_name / voice_name are the CLEAN catalog names, resolved server-side
// (src/tools/_shared.js on submit, get_generation_status on completion). The raw
// ids stay in sc.model / sc.voice for Recreate + model context — never for display.
// 'Generations' is the server's placeholder when a status check spans
// several generations and no single model is known (src/tools/generate.js).
// It is not a model: rendered as one it showed a "G Generations" brand chip.
function modelLabel(sc) {
  var m = sc.model_name || sc.model;
  return m && m !== 'Generations' ? m : '';
}
function voiceLabel(sc) { return sc.voice_name || sc.voice || (sc.settings || {}).voice; }

// generate_speech controls. What the API reports it APPLIED wins: \`speech\`
// (status / completed payload; a key there is authoritative even when null),
// then the raw status result's own fields, then what the caller submitted.
var SPEECH_KEYS = ['eleven_model', 'turbo', 'speaking_speed', 'stability', 'similarity_boost', 'enforce_language',
  'output_format', 'audio_effect', 'audio_effect_strength', 'seed'];
var SPEECH_MODELS = { eleven_v4: 'V4', eleven_v3: 'V3', eleven_multilingual_v2: 'V2' };
var SPEECH_FORMATS = { mp3_44100_128: 'MP3 128', mp3_44100_192: 'MP3 192', wav_44100: 'WAV' };
function withSpeech(settings, a) {
  SPEECH_KEYS.forEach(function (k) { if (a && a[k] != null) settings[k] = a[k]; });
  return settings;
}
function speechVal(sc, k) {
  if (sc.speech && Object.prototype.hasOwnProperty.call(sc.speech, k)) return sc.speech[k];
  var vs = sc.voice_settings || {};
  if (vs[k] != null) return vs[k];
  if (sc[k] != null) return sc[k];
  return (sc.settings || {})[k];
}
function num(v) { return String(Math.round(Number(v) * 100) / 100); }
function speechChipsHTML(sc) {
  if (sc.tool !== 'generate_speech' && !sc.speech) return '';
  var h = '', v;
  v = speechVal(sc, 'eleven_model'); if (v) h += chip('Model ' + esc(SPEECH_MODELS[v] || v));
  if (speechVal(sc, 'turbo') === true) h += chip('Turbo');
  v = speechVal(sc, 'speaking_speed'); if (v != null) h += chip('Speed ' + esc(num(v)) + '×');
  v = speechVal(sc, 'stability'); if (v != null) h += chip('Stability ' + esc(num(v)));
  v = speechVal(sc, 'similarity_boost'); if (v != null) h += chip('Similarity ' + esc(num(v)));
  v = speechVal(sc, 'enforce_language');
  h += chip('Language ' + (v ? esc(String(v).toUpperCase()) : 'Auto'));
  v = speechVal(sc, 'output_format'); if (v) h += chip(esc(SPEECH_FORMATS[v] || v));
  v = speechVal(sc, 'audio_effect');
  if (v && v !== 'none') {
    var strength = speechVal(sc, 'audio_effect_strength');
    var name = String(v).replace(/_/g, ' ');
    h += chip(esc(name.charAt(0).toUpperCase() + name.slice(1)) +
      (strength != null && Number(strength) < 1 ? ' ' + Math.round(Number(strength) * 100) + '%' : ''));
  }
  v = speechVal(sc, 'seed'); if (v != null) h += chip('Seed ' + esc(String(v)));
  return h;
}

// @VisualDNA / #Moodboard mentions are the tag syntax the server resolves into
// real reference assets — rendering them as flat prose hid the single most
// consequential part of the prompt. Escape FIRST, then wrap: the pattern only
// matches after a boundary, so an email or a #fff hex never lights up.
// DOUBLE backslashes: this whole file is a JS template literal, so a single
// backslash-s / backslash-w is eaten before the browser ever sees it. This was
// emitting /(^|[s([{"'>])([@#][A-Za-z][w-]*)/g — character classes of the
// LITERAL letters s and w — so "@zohar_apocalypse" highlighted as just "@z",
// and a mention after a space (rather than at the very start of the prompt)
// did not highlight at all.
// The boundary is a NEGATIVE set, not a whitelist of openers. The old
// whitelist ([\s([{"'>]) meant any other character glued to a mention killed
// the chip — "×@tel_aviv_invasion" rendered as flat text. Excluding word chars
// keeps the thing that whitelist was really protecting: an email's "a@b.com"
// has a word char before the @, so it still never lights up. (. and - are in
// the set for the same reason: "file.name@host", "co-op@x".)
var MENTION_RE = /(^|[^\\w@.-])(@(?:Image|Video|Audio) ?\\d+|[@#][A-Za-z][\\w-]*)/g;
// Tag -> thumbnail: DNA / moodboard by name, "@ImageN" by reference position.
// Keys drop case and punctuation so @Kobi_Run finds the DNA named "Kobi Run".
function mentionKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function mentionThumbs(sc) {
  var m = {};
  if (!sc) return m;
  (sc.visual_dnas || []).concat(sc.moodboards || []).forEach(function (d) {
    if (d && d.thumbnail) m[mentionKey(d.name)] = d.thumbnail;
  });
  var refs = Array.isArray(sc.reference_images) ? sc.reference_images : (sc.reference_image ? [sc.reference_image] : []);
  refs.forEach(function (u, i) { if (typeof u === 'string') m['image' + (i + 1)] = u; });
  return m;
}
// #ff8800 / #fff are hex colors, and prompts are full of them. A moodboard tag
// that happens to be 3 or 6 hex letters loses this coin flip; a grading note
// mistaken for a moodboard is the worse read.
var HEX_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
function promptHTML(text, sc) {
  var thumbs = mentionThumbs(sc);
  return esc(text || '').replace(MENTION_RE, function (m, pre, tag) {
    if (HEX_RE.test(tag)) return m;
    var src = thumbs[mentionKey(tag)];
    var face = src ? '<img class="k-mention-face" src="' + esc(src) + '" alt="" loading="lazy" onerror="this.style.display=\\'none\\'">' : '';
    return pre + '<span class="k-mention" dir="ltr">' + face + tag + '</span>';
  });
}

function ownedHost(url) {
  try { return /(?:^|\\.)kolbo\\.ai$|digitaloceanspaces\\.com$/i.test(new URL(url).hostname); }
  catch (e) { return false; }
}
function preferKolbo(urls) {
  var list = (urls || []).filter(function (u) { return typeof u === 'string' && u; });
  var ours = list.filter(ownedHost);
  return ours.length ? ours : list;
}
function displayKind(sc) {
  var urls = preferKolbo(sc.urls || []);
  var first = (urls[0] || '').split('?')[0].toLowerCase();
  if (/\\.(mp4|mov|webm|mkv)$/.test(first) || /video-elements-results|generated-videos/.test(first)) return 'video';
  if (/\\.(mp3|wav|m4a|aac|ogg|flac)$/.test(first)) return 'audio';
  var kind = sc.kind;
  if (kind === 'video' || kind === 'audio' || kind === '3d' || kind === 'model3d') return kind;
  if (kind === 'scenes' || (kind === 'status' && sc.scenes && sc.scenes.length)) {
    // A finished prompts[] batch is kind:'scenes' whatever it generated, so an
    // image batch wore a "video" chip. Read the media the scenes actually hold;
    // before there is any, Creative Director's own mode says which it will be.
    var held = sceneItems(sc).map(function (it) { return it.type; });
    if (!sc.batch && held.indexOf('video') >= 0) return 'video';
    if (held.length) return held.every(function (k) { return k === held[0]; }) ? held[0] : '';
    if (sc.batch) return ''; // finished without a file: transcripts, chat answers
    var mode = (sc.settings || {}).mode;
    return mode === 'image' || mode === 'video' ? mode : kind === 'status' ? '' : 'video';
  }
  var tool = sc.tool || '';
  if (/video|elements|lipsync|first_last_frame/.test(tool)) return 'video';
  if (/music|speech|sound/.test(tool)) return 'audio';
  if (/3d/.test(tool)) return '3d';
  if (kind === 'status') return '';
  return kind || 'image';
}

function resolutionLabel(sc) {
  var s = sc.settings || {};
  var resolution = String(s.resolution || '');
  var model = String(sc.model || '');
  var draft = s.is_draft === false || sc.is_draft === false ? false : /-draft$/i.test(resolution) || /-draft$/i.test(model) || s.is_draft === true || sc.is_draft === true;
  var pixels = resolution.replace(/-draft$/i, '');
  return draft ? (pixels ? pixels + ' Draft' : 'Draft') : resolution;
}

function renderChips(sc) {
  var h = modelChipHTML(modelLabel(sc), sc.model_icon);
  var s = sc.settings || {};
  var kind = displayKind(sc);
  // One chip says what and how many: "7 images", not "image" + "×7".
  var many = sc.count > 1;
  var noun = kind === '3d' ? '3D model' : kind === 'audio' ? 'track' : kind;
  if (kind) h += chip(iconFor(kind) + ' ' + (many ? sc.count + ' ' + esc(noun) + 's' : (kind === '3d' ? '3D' : esc(kind))));
  // Shot count when we know it, otherwise just say multishot is on — the
  // provider picks the count in that case, and showing nothing made an
  // enabled toggle look like it had not applied.
  var shotLabel = s.shots > 1 ? (s.shots + ' shots') : (s.multi_shot ? 'multishot' : '');
  if (s.duration) h += chip(ICONS.clock + ' ' + fmtDur(s.duration) + (shotLabel ? ' · ' + shotLabel : ''));
  else if (shotLabel) h += chip(shotLabel);
  var resolutionText = resolutionLabel(sc);
  if (resolutionText) h += chip(esc(resolutionText));
  if (s.aspect_ratio) h += chip(esc(s.aspect_ratio));
  if (s.quality) h += chip(esc(s.quality) + ' quality');
  if (s.enhance_prompt) h += chip(ICONS.sparkle + ' enhanced');
  if (s.web_search) h += chip('web search');
  // Ids where we have them (title = the id, so it can be copied / reused),
  // falling back to the old count/boolean shape for payloads generated before
  // the ids were carried.
  h += dnaChipsHTML(sc, s);
  h += moodboardChipsHTML(sc, s);
  // The template section below already names the preset with its thumbnail.
  if ((s.preset_id || s.preset_name || s.preset) && !templateHTML(sc)) {
    var presetName = s.preset_name || (typeof s.preset === 'string' && s.preset !== 'true' ? s.preset : '');
    var face = s.preset_thumbnail
      ? '<img src="' + esc(s.preset_thumbnail) + '" alt="" loading="lazy" onerror="this.style.display=\\'none\\'">'
      : '';
    h += chipT(face + esc(presetName || 'preset'), s.preset_id || presetName);
  }
  if (s.cinematic) h += chip('cinematic');
  if (s.audio) h += chip(ICONS.sound + ' audio');
  var voice = voiceLabel(sc);
  if (voice) {
    var face = sc.voice_thumbnail
      ? '<img class="k-voice-thumb" src="' + esc(sc.voice_thumbnail) + '" alt="" loading="lazy" onerror="this.style.display=\\'none\\'">'
      : ICONS.mic;
    h += chip(face + ' ' + esc(voice));
  }
  h += speechChipsHTML(sc);
  if (s.mode && s.mode !== kind) h += chip(esc(editLabel(s.mode)));
  if (Array.isArray(s.details)) s.details.forEach(function (d) { if (d) h += chip(esc(String(d))); });
  if (many && !kind) h += chip(sc.count + ' items');
  h += templateHTML(sc) + referenceHTML(sc);
  el('chips').innerHTML = h;
  playRefs();
}
// A looping input clip downloads whole, so a chat full of cards nobody looks at must
// not fetch them. Runs after every chip redraw, which makes new <video> elements.
function playRefs() {
  if (!seen) { whenSeenFns.push(playRefs); return; }
  Array.prototype.forEach.call(el('chips').querySelectorAll('video[data-src]'), function (v) {
    v.setAttribute('src', v.getAttribute('data-src'));
    v.removeAttribute('data-src');
  });
}

var REF_VIDEO_RE = /\\.(mp4|mov|webm|mkv|avi|m4v)(\\?|#|$)/i;
var REF_AUDIO_RE = /\\.(mp3|wav|m4a|aac|ogg|flac)(\\?|#|$)/i;

// Every reference the generation was actually given — images, videos AND audio.
// Kind is taken from the URL rather than from which field it arrived in: callers
// legitimately pack a video into reference_images (Elements files, v2v
// elements), and an <img> pointed at an .mp4 renders nothing, so those
// references were silently invisible. Extension wins, field is the fallback.
function refKind(url, fallback) {
  if (REF_VIDEO_RE.test(url)) return 'video';
  if (REF_AUDIO_RE.test(url)) return 'audio';
  return fallback;
}
// What a finished file is. The set it came in may hold others: one status check can cover
// a picture, a song and a 3D model.
function fileKind(url, fallback) {
  if (/\\.(glb|gltf|fbx|obj|usdz)(\\?|#|$)/i.test(url)) return '3d';
  return refKind(url, /^(video|audio|3d)$/.test(fallback) ? fallback : 'image');
}
function collectRefs(sc) {
  var out = [];
  var push = function (list, fallback) {
    (Array.isArray(list) ? list : []).forEach(function (url) {
      if (typeof url !== 'string' || !url) return;
      if (out.some(function (r) { return r.url === url; })) return;
      out.push({ url: url, kind: refKind(url, fallback) });
    });
  };
  push(sc.reference_images && sc.reference_images.length ? sc.reference_images
    : (sc.reference_image ? [sc.reference_image] : []), 'image');
  push(sc.reference_videos, 'video');
  push(sc.reference_audio, 'audio');
  return out;
}
// These tools build on the attached audio, so it is the source, not a reference.
var SOURCE_AUDIO_TOOLS = { cover_music: 1, extend_music: 1, add_vocals: 1, add_instrumental: 1 };
// The strip is one line: past REF_SLOTS pictures the last slot becomes "+N". The
// hidden ones stay as [data-peek] nodes, so the tile opens the lightbox on them.
var REF_SLOTS = 8;
function referenceHTML(sc) {
  var refs = collectRefs(sc);
  var h = '';
  var visual = refs.filter(function (r) { return r.kind !== 'audio'; }).length;
  var shown = visual > REF_SLOTS ? REF_SLOTS - 1 : visual;
  var seen = 0;
  for (var i = 0; i < refs.length; i++) {
    var url = esc(refs[i].url);
    var title = 'Reference ' + refs[i].kind + ' ' + (i + 1) + ' of ' + refs.length;
    var peek = ' data-peek="' + url + '" data-peek-kind="' + refs[i].kind + '" data-peek-cap="' + title + '" data-peek-inline="true"';
    if (refs[i].kind !== 'audio' && ++seen > shown) {
      h += seen === shown + 1
        ? '<button type="button" class="k-ref-more k-peek-hit" title="Show all ' + visual + ' references" aria-label="Show all ' + visual + ' references"' + peek + '>+' + (visual - shown) + '</button>'
        : '<span hidden' + peek + '></span>';
    } else if (refs[i].kind === 'video') {
      // Plays in a silent loop so the input's motion is readable at a glance.
      // #t=0.1 so it is a real frame, not black, wherever autoplay is refused.
      // data-src: playRefs() starts the download once the card is on screen.
      h += '<video class="k-ref-thumb k-peek-hit" data-src="' + url + '#t=0.1" autoplay loop muted playsinline title="'
        + title + '"' + peek + ' onerror="this.style.display=\\'none\\'"></video>';
    } else if (refs[i].kind === 'audio') {
      h += '<span class="k-ref-audio" title="' + title + '"><span>' + ICONS.sound + (SOURCE_AUDIO_TOOLS[sc.tool] ? ' Source audio' : ' audio ref') + '</span><audio controls preload="none" src="' + url + '"></audio></span>';
    } else {
      h += '<img class="k-ref-thumb k-peek-hit" src="' + url + '" alt="" loading="lazy" title="' + title + '"'
        + peek + ' onerror="this.style.display=\\'none\\'">';
    }
  }
  // Local files the caller passed by path: the iframe cannot load them and they
  // are only uploaded during the run, so name them instead of showing nothing.
  // The finished card carries the uploaded thumbnails and drops these.
  if (sc.phase !== 'completed' && Array.isArray(sc.local_references) && !refs.length) {
    sc.local_references.forEach(function (name) {
      h += '<span class="k-chip" title="' + esc(name) + '">' + ICONS.image + ' ' + esc(String(name).slice(0, 24)) + '</span>';
    });
  }
  return h ? '<div class="k-input-section"><span class="k-input-label">References</span><div class="k-input-media">' + h + '</div></div>' : '';
}
function templateHTML(sc) {
  var s = sc.settings || {};
  if (!s.preset_id && !s.preset_name && !s.preset_thumbnail) return '';
  var name = s.preset_name || 'Selected template';
  var url = s.preset_thumbnail;
  var media = url ? '<img class="k-template-thumb k-peek-hit" src="' + esc(url) + '" alt="' + esc(name)
    + '" loading="lazy" data-peek="' + esc(url) + '" data-peek-kind="image" data-peek-cap="' + esc(name) + '">'
    : '<span class="k-template-placeholder">' + ICONS.image + '</span>';
  return '<div class="k-input-section"><span class="k-input-label">Template</span><div class="k-template">'
    + media + '<span>' + esc(name) + '</span></div></div>';
}
// Which characters/looks are locked into this generation — by face and name,
// resolved from visual_dna_ids server-side. "1 Visual DNA" told the user nothing
// about WHICH DNA. Up to DNA_CHIP_MAX get their own named chip; beyond that they
// collapse into one stack of overlapping faces whose tooltip lists every name,
// so a 12-DNA scene can't push the model and aspect chips off the card.
var DNA_CHIP_MAX = 3;
function dnaFaceHTML(dna, cls) {
  if (dna.thumbnail) {
    return '<img class="' + cls + '" src="' + esc(dna.thumbnail) + '" alt="" loading="lazy" onerror="this.style.display=\\'none\\'">';
  }
  return '';
}
// A DNA is a set (reference sheet + up to 4 stills), not one face. Each still is
// its own lightbox target, so a click pages through the whole set.
function dnaFanHTML(dna) {
  var imgs = Array.isArray(dna.images) && dna.images.length ? dna.images : (dna.thumbnail ? [dna.thumbnail] : []);
  if (!imgs.length) return '';
  return '<span class="k-dna-fan">' + imgs.slice(0, 4).map(function (u, i) {
    return '<img class="k-dna-still" src="' + esc(u) + '" alt=""' + peekAttrs(u, 'image', dna.name + (imgs.length > 1 ? ' · ' + (i + 1) + '/' + imgs.length : ''))
      + ' loading="lazy" onerror="this.style.display=\\'none\\'">';
  }).join('') + '</span>';
}
function dnaChipsHTML(sc, s) {
  var dnas = Array.isArray(sc.visual_dnas) ? sc.visual_dnas : [];
  if (!dnas.length) {
    // Payloads from before the ids were resolved (or an offline resolve).
    var ids = s.visual_dna_ids || [];
    if (ids.length) return chipT(ids.length + ' Visual DNA', ids.join('\\n'));
    if (s.visual_dna) return chip(esc(s.visual_dna) + ' Visual DNA');
    return '';
  }
  var h = '';
  if (dnas.length <= DNA_CHIP_MAX) {
    for (var i = 0; i < dnas.length; i++) {
      h += '<span class="k-chip k-dna-chip" title="' + esc(dnas[i].id) + '">'
        + dnaFanHTML(dnas[i]) + esc(dnas[i].name) + '</span>';
    }
    return h;
  }
  var names = [];
  var stack = '';
  for (var j = 0; j < dnas.length; j++) {
    names.push(dnas[j].name);
    if (j < 4) {
      var full = dnas[j].url || dnas[j].thumbnail; // thumbnail is a small copy
      stack += '<span class="k-dna-stack-item' + (full ? ' k-peek-hit' : '') + '"'
        + peekAttrs(full, 'image', dnas[j].name) + '>'
        + dnaFaceHTML(dnas[j], 'k-dna-face') + '</span>';
    }
  }
  return '<span class="k-chip k-dna-stack" title="' + esc(names.join('\\n')) + '">'
    + stack + dnas.length + ' Visual DNA</span>';
}
function moodboardChipsHTML(sc, s) {
  var boards = Array.isArray(sc.moodboards) ? sc.moodboards : [];
  if (!boards.length) {
    var ids = s.moodboard_ids || (s.moodboard_id ? [s.moodboard_id] : []);
    if (ids.length) return chip(ids.length > 1 ? ids.length + ' moodboards' : 'moodboard');
    if (s.moodboard) return chip('moodboard');
    return '';
  }
  var h = '';
  for (var i = 0; i < boards.length; i++) {
    h += '<span class="k-chip' + (boards[i].thumbnail ? ' k-peek-hit' : '') + '" title="' + esc(boards[i].name) + '"'
      + peekAttrs(boards[i].thumbnail, 'image', boards[i].name) + '>'
      + dnaFaceHTML(boards[i], 'k-dna-face') + esc(boards[i].name) + '</span>';
  }
  return h;
}
// Labels read as words: "Image", "Enhanced", "Web search" — the first letter
// of the visible text (after any leading icon markup) is uppercased. Digits
// first ("1080p", "16:9", "7 images") are left alone.
function capLabel(inner) {
  return String(inner).replace(/(^|>)(\\s*)([a-z])/, function (m, gt, sp, ch) { return gt + sp + ch.toUpperCase(); });
}
function chip(inner) { return '<span class="k-chip">' + capLabel(inner) + '</span>'; }
// image_tools / video_tools operation ids -> the words a user reads. Unknown ids
// fall back to the id with spaces, never the raw snake_case.
var EDIT_LABELS = {
  upscale: 'Upscale', clarity_upscale: 'Clarity upscale', reframe: 'Reframe', zoom_out: 'Expand',
  removebg: 'Remove background', remove_background: 'Remove background', background_replace: 'Replace background',
  enhance_skin: 'Skin enhance', enhance: 'Photo enhance', inpaint: 'Inpaint', erase: 'Erase', face_swap: 'Face swap',
  camera_angle: 'Camera angle', split: 'Split grid', split_upscale: 'Split + upscale', multi_shot: 'Multi-shot',
  magic_edit: 'Magic edit', generate_audio: 'Add audio', remove_watermark: 'Remove watermark', extend: 'Extend',
  lipsync: 'Lipsync', retake: 'Retake', draft_enhance: 'Finalize draft', draft_quote: 'Draft quote'
};
function editLabel(mode) { return EDIT_LABELS[mode] || String(mode).split('_').join(' '); }
// Same chip with a hover title — used to surface the asset id behind a
// "2 Visual DNA" / "preset" label without spending chip width on it.
function chipT(inner, title) {
  return '<span class="k-chip" title="' + esc(title) + '">' + capLabel(inner) + '</span>';
}
function iconFor(kind) {
  switch (kind) {
    case 'image': return ICONS.image;
    case 'video': case 'scenes': return ICONS.video;
    case 'audio': return ICONS.audio;
    case '3d': return ICONS.cube;
    default: return ICONS.sparkle;
  }
}

/* ---------- generating ---------- */
function isBatch(sc) { return !!(sc && sc.generation_ids && sc.generation_ids.length > 1); }

// Columns for a batch grid. Video caps at 2 per row: a 16:9 cell in a 4-up
// grid lands around 200px inside a chat card, which is too small to judge a
// shot and far too small to scrub once <video controls> appears. Images stay
// 4-up — they read fine as contact-sheet tiles.
function gridCols(count, kind) {
  return Math.min(count, kind === 'video' || kind === 'audio' ? 2 : 4);
}

// A set of several kinds takes the columns its players need.
function widestKind(kinds) {
  return kinds.indexOf('video') >= 0 ? 'video' : kinds.indexOf('audio') >= 0 ? 'audio' : kinds[0];
}

// Batch prompts routinely share a long identical preamble (a locked global
// look, style rules, duration). Clamping from the left then renders EVERY
// caption as the same string — four cells all reading "Total: 8s [GLOBAL LOOK
// - LOCKED]…" identify nothing. Drop the shared prefix so the caption shows
// the part that actually differs. Full text stays in the tooltip.
function batchCaptions(prompts) {
  var list = (prompts || []).map(function (p) { return String(p == null ? '' : p); });
  if (list.length < 2) return list;
  var first = list[0], n = first.length;
  for (var i = 1; i < list.length && n > 0; i++) {
    var j = 0;
    while (j < n && j < list[i].length && list[i].charAt(j) === first.charAt(j)) j++;
    n = j;
  }
  // Short shared runs are just coincidence ("A ", "The "), not a preamble.
  if (n < 12) return list;
  // Back up to a word boundary so a label never starts mid-word.
  var cut = n;
  while (cut > 0 && !/\\s/.test(first.charAt(cut - 1))) cut--;
  if (!cut) cut = n;
  return list.map(function (p) {
    var rest = p.slice(cut).trim();
    // A prompt identical to the prefix has nothing distinct to show — keep it
    // whole rather than rendering an empty chip.
    return rest ? '… ' + rest : p;
  });
}
function capAt(sc, i) {
  if (!sc || !sc.prompts || !sc.prompts[i]) return '';
  if (!sc._caps) sc._caps = batchCaptions(sc.prompts);
  return sc._caps[i] || sc.prompts[i];
}
// The label on a tile; full is the tooltip when the label is a shortened prompt.
function captionHTML(text, full) {
  return text ? '<span class="k-skel-cap" dir="auto" title="' + esc(full || text) + '">' + esc(text) + '</span>' : '';
}

// Prompts of a set the server would not take: they never became a tile, so say so.
function refusedHTML(sc) {
  return (sc.failed_submissions || []).map(function (f) {
    var what = batchCaptions((sc.prompts || []).concat([f.prompt])).pop();
    if (what.length > 80) what = what.slice(0, 79) + '…';
    return '<div>' + ICONS.warn + '<span>Not accepted: “<bdi>' + esc(what) + '</bdi>”. ' + esc(f.error || '') + '</span></div>';
  }).join('');
}

// A completed TOOL CALL is not a completed GENERATION. When a generate_* call
// outlives its poll window on a text host (Claude desktop over stdio), the
// server answers with a kind:'status' grid whose items are still processing,
// and that used to render as a dead card of "processing" badges that never
// polled again: the user watched skeletons that would never fill while the
// images landed in the library. Turn any such payload back into a LIVE card,
// the same generating/polling path a fresh submit takes, cells filled per id.
// Finished results by generation id, in this origin's localStorage (every call is
// try/catch: private windows and blocked storage must change nothing).
var DONE_PREFIX = 'kolbo:done:';
var DONE_KEEP = 40;
function doneKey(sc) {
  var ids = sc && sc.generation_ids;
  var id = (sc && sc.generation_id) || (ids && ids[0]);
  return id ? DONE_PREFIX + (ids && ids.length > 1 ? ids.join(',') : id) : '';
}
function cacheDone(done) { remember(DONE_PREFIX, DONE_KEEP, doneKey(done), { t: Date.now(), d: done }); }
// Stores a row and drops the oldest of its kind. False when this app keeps nothing.
function remember(prefix, keep, key, row) {
  try {
    var raw = key && JSON.stringify(row);
    if (!raw || raw.length > 200000) return false;
    localStorage.setItem(key, raw);
    var rows = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(prefix) === 0) {
        var t = 0;
        try { t = JSON.parse(localStorage.getItem(k)).t || 0; } catch (e) {}
        rows.push({ k: k, t: t });
      }
    }
    rows.sort(function (x, y) { return y.t - x.t; });
    rows.slice(keep).forEach(function (r) { localStorage.removeItem(r.k); });
    return true;
  } catch (e) { return false; }
}
// The assistant hears about a failure once, not again each time the chat is opened. Where
// nothing can be stored, only a card that saw the job run may tell it.
var TOLD_PREFIX = 'kolbo:told:';
function tellFailure(sc, text) {
  var key = doneKey(sc).replace(DONE_PREFIX, TOLD_PREFIX);
  try { if (localStorage.getItem(key)) return; } catch (e) {}
  if (remember(TOLD_PREFIX, 200, key, { t: Date.now() }) || sawRunning) tellModel(text);
}
function cachedDone(sc) {
  try {
    var key = doneKey(sc);
    var o = key && JSON.parse(localStorage.getItem(key) || 'null');
    var d = o && o.d;
    if (!d || d.phase !== 'completed') return null;
    // Older cards stored a Creative Director batch as finished on its first check.
    // No media and no final items is not a finished result: keep polling.
    var settled = d.items && d.items.length && d.items.every(function (it) { return isTerminal(it.state); });
    return (d.urls && d.urls.length) || (d.scenes && d.scenes.length) || (d.ended && d.ended.length) || settled ? d : null;
  } catch (e) { return null; }
}
// Another card about the same job may have stored the result last, and a status check does
// not know what was asked for: that stays as this card has it.
function withDone(sc, d) {
  var done = Object.assign({}, sc, d, {
    tool: sc.tool || d.tool, prompt: d.prompt || sc.prompt, // enhance_prompt: the one that was used
    settings: Object.assign({}, d.settings, sc.settings),
    open_url: sc.open_url || d.open_url, session_id: sc.session_id || d.session_id, project_id: sc.project_id || d.project_id,
    _caps: undefined
  });
  if ((sc.prompts || []).some(Boolean)) done.prompts = sc.prompts;
  if (!modelLabel(d)) { done.model = sc.model; done.model_name = sc.model_name; done.model_icon = sc.model_icon; }
  return done;
}
function isTerminal(s) { return s === 'completed' || s === 'failed' || s === 'cancelled'; }
function liveFromStatus(sc) {
  if (sc && sc.phase === 'completed' && sc.tool === 'get_creative_director_status' && sc.generation_id && sc.state && !isTerminal(sc.state)) {
    // Scenes are not generations: their tile ids cannot be polled, the batch id can.
    return Object.assign({}, sc, {
      phase: 'generating', kind: 'scenes', tool: 'generate_creative_director', items: undefined,
      poll_tool: 'get_creative_director_status', status_args: { generation_id: sc.generation_id, wait: true }
    });
  }
  if (!sc || sc.phase !== 'completed' || !Array.isArray(sc.items) || !sc.items.length) return sc;
  if (sc.tool === 'get_creative_director_status' && isTerminal(sc.state)) {
    // The server leaves a scene of a stopped set on "processing": it ended with the set.
    return Object.assign({}, sc, { items: sc.items.map(function (it) {
      return sc.state === 'completed' || isTerminal(it.state) ? it : Object.assign({}, it, { state: sc.state });
    }) });
  }
  var ids = sc.items.map(function (it) { return it && it.id; });
  if (ids.some(function (id) { return !id; })) return sc;
  if (!sc.items.some(function (it) { return !isTerminal(it.state); })) return sc;
  // The files that are there say what the jobs make, and before there is one, their type or
  // the tool that made them. A plain status check with unknown or mixed types: no label.
  var kind = sc.kind;
  if (kind === 'status' || !kind) {
    var there = sc.items.filter(function (it) { return it.url; })[0];
    var kinds = sc.items.map(function (it) { return kindFromType(it.type); });
    kind = kinds.every(function (k) { return k === kinds[0]; }) ? kinds[0] : 'status';
    if (there || (kind === 'status' && sc.tool !== 'get_generation_status')) kind = kindFromTool(sc.tool, { urls: [there && there.url] });
  }
  var live = Object.assign({}, sc, {
    phase: 'generating', kind: kind, items: undefined,
    count: ids.length, poll_tool: 'get_generation_status', generation_id: ids[0]
  });
  if (ids.length > 1) {
    live.generation_ids = ids;
    live.prompts = sc.items.map(function (it) { return it.title || ''; });
    live.status_args = { generation_ids: ids, wait: true };
  } else {
    live.status_args = { generation_id: ids[0], wait: true };
  }
  return live;
}
// Multi-id status responses carry their per-generation results as items[] in
// structuredContent (the shape the status grid renders) and as generations[]
// only in the text, and structured() reads structuredContent first, so a live
// batch card never saw generations[] on a host that ships structuredContent.
function itemsToGens(items) {
  if (!Array.isArray(items)) return null;
  return items.map(function (it) {
    return {
      generation_id: it.id, state: it.state, error: it.error, http_status: it.http_status, credits_used: it.credits_used,
      result: {
        urls: Array.isArray(it.urls) ? it.urls : (it.url ? [it.url] : []),
        playback_urls: it.playback_urls,
        model: it.model, model_name: it.model_name, model_icon: it.model_icon,
        reference_images: it.reference_images
      }
    };
  });
}

function renderGenerating(sc) {
  el('card').classList.remove('k-done', 'k-details');
  // A generation this widget origin already saw finish paints finished at once,
  // not "Generating" until a poll gets through the host's queue.
  var hit = cachedDone(sc);
  if (hit) {
    state = hit = withDone(sc, hit);
    el('credits').textContent = hit.credits_used != null ? fmtCredits(hit.credits_used) : '';
    renderResult(hit);
    return;
  }
  paintGenerating(sc);
  schedulePoll(sc);
}

// The warning replaced the canvas and Stop. The first answer that says the job runs brings them back.
var trackingLost = false;
function trackingFound(sc) { if (trackingLost) paintGenerating(sc); }

function paintGenerating(sc) {
  trackingLost = false;
  setPhaseChip('Generating', true);
  var n = Math.min(sc.count || 1, isBatch(sc) ? 8 : 4);
  var kind = displayKind(sc);
  var shape = kind === 'video' || kind === 'audio' ? 'video' : 'square';
  var cells = '';
  for (var i = 0; i < n; i++) {
    cells += '<div class="k-skel ' + shape + '" data-cell="' + i + '">' + captionHTML(capAt(sc, i), sc.prompts && sc.prompts[i]) + '</div>';
  }
  // Grid class caps at n4 — the auto-fill rule handles any larger batch count.
  el('stage').innerHTML = '<div class="k-gen-grid n' + gridCols(n, kind) + '">' + cells + '</div>';
  renderStopButton(sc);
}

/* ---------- silent host ----------
   Claude's desktop app often accepts a card's tools/call and never answers it. Say so
   instead of spinning for hours; polling goes on, and any answer brings the card back. */
var SILENT_HOST_MS = 30000, hostSilent = false, silentTimer = null;
function watchForSilence(sc) {
  clearTimeout(silentTimer);
  silentTimer = setTimeout(function () { showSilentHost(sc); }, SILENT_HOST_MS);
}
function showSilentHost(sc) {
  if (cancelRequested || !state || state.phase === 'completed' || state.phase === 'failed') return;
  hostSilent = true;
  setPhaseChip('No updates here', false);
  el('stage').innerHTML = '<div class="k-error">' + ICONS.clock + ' This app is not sending updates to the card. Your result may already be ready in Kolbo.</div>';
  el('actions').innerHTML = '<button class="k-btn primary" id="silent-open">' + ICONS.open + ' Open in Kolbo</button>';
  once(el('silent-open'), function () { return window.kolbo.openLink(kolboUrl(sc)); });
  window.kolbo.notifySize();
}
function hostAnswered(sc) {
  if (!hostSilent) return;
  hostSilent = false;
  if (!cancelRequested && state && state.phase !== 'completed' && state.phase !== 'failed') paintGenerating(sc);
}

/* ---------- cancel ----------
   Returns null when the card has no id to cancel (nothing to offer). */
function cancelSpec(sc) {
  if (isBatch(sc)) return { batch: sc.generation_ids };
  if (!sc.generation_id) return null;
  return { tool: 'cancel_generation', args: { generation_id: sc.generation_id } };
}

// The server's reason without the code at its end. A timeout is written for the assistant.
function plainReason(why) {
  why = String(why || '');
  return /timed out/i.test(why) ? '' : why.replace(/\\s*\\[[A-Z_]+\\]/g, '').trim();
}

// note: why the last try did not stop it, shown until the next one.
function renderStopButton(sc, note) {
  var spec = cancelSpec(sc);
  if (!spec) { el('actions').innerHTML = ''; return; }
  var armTimer = null;
  function idle(why) {
    clearTimeout(armTimer);
    el('actions').innerHTML = '<button class="k-btn ghost" id="stop-btn">' + ICONS.x + ' Stop</button>' +
      (why ? '<span class="k-stop-ask" role="status" dir="auto">' + esc(why) + '</span>' : '');
    el('stop-btn').onclick = function () {
      el('actions').innerHTML =
        '<span class="k-stop-ask">Stop this generation?</span>' +
        '<button class="k-btn ghost" id="stop-keep">Keep</button>' +
        '<button class="k-btn danger" id="stop-btn">' + ICONS.x + ' Stop</button>';
      el('stop-keep').onclick = function () { idle(); };
      el('stop-btn').onclick = function () { clearTimeout(armTimer); stopNow(sc, spec); };
      if (window.kolbo && window.kolbo.notifySize) window.kolbo.notifySize();
      armTimer = setTimeout(function () { idle(); }, 5000);
    };
  }
  idle(note);
}

function stopNow(sc, spec) {
  var btn = el('stop-btn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="k-spin"></span> Stopping';
  }
  var keep = el('stop-keep');
  if (keep) keep.disabled = true;
  // Stop polling immediately so a long-wait status call that lands mid-cancel
  // cannot repaint the card back into "Generating".
  cancelRequested = true;
  clearTimeout(pollTimer);
  // Batch: cancel every id; report combined refund. Entries that already finished
  // return cancelled:false. Unless every id was cancelled the card goes back to
  // polling, so results the user already has are shown, not thrown away.
  var call = spec.batch
    ? Promise.all(spec.batch.map(function (id) {
        return window.kolbo.callTool('cancel_generation', { generation_id: id }, SILENT_HOST_MS)
          .then(function (r) { return structured(r) || {}; })
          .catch(function (e) { return { silent: noAnswer(e) }; });
      })).then(function (sts) {
        var refund = 0;
        sts.forEach(function (s) { if (s.credits_refunded) refund += s.credits_refunded; });
        var gone = spec.batch.filter(function (id, i) { return sts[i].cancelled === true; });
        // A tile that had already finished was not meant to stop.
        var kept = sts.filter(function (s, i) {
          var cell = el('stage').querySelector('[data-cell="' + i + '"]');
          return s.cancelled !== true && !(cell && cell.getAttribute('data-done'));
        });
        return {
          silent: sts.every(function (s) { return s.silent; }),
          kept: kept.length,
          reason: kept.map(function (s) { return s.reason; }).filter(Boolean)[0],
          cancelled: gone.length > 0,
          some: gone.length < spec.batch.length ? gone : null,
          credits_refunded: refund || undefined
        };
      })
    : window.kolbo.callTool(spec.tool, spec.args, SILENT_HOST_MS).then(function (r) { return structured(r) || {}; });
    call.then(function (st) {
      if (!st || st.cancelled !== true) {
        // Empty host ack used to land here as {} and the card painted
        // cancelled while the job kept running. Only an explicit cancel counts.
        return resumeAfterStop(sc, 'Could not stop it', (st || {}).reason, (st || {}).silent);
      }
      if (st.some) {
        tellModel('The user cancelled ' + st.some.join(', ') + '.' + (st.credits_refunded ? ' ' + st.credits_refunded + ' credits refunded.' : '') +
          ' Do not poll or retry those. The rest of the set had finished or is still running, and the card keeps following it.');
        return resumeAfterStop(sc, st.kept ? 'Could not stop all of them' : '', st.reason);
      }
      if (sc.poll_tool !== 'get_creative_director_status') return renderCancelled(st.credits_refunded);
      return window.kolbo.callTool(sc.poll_tool, { generation_id: sc.generation_id, wait: false }, SILENT_HOST_MS)
        .then(function (r) { return structured(r) || {}; }, function () { return {}; })
        .then(function (now) { renderStopped(sc, now, st.credits_refunded); });
  }).catch(function (e) { resumeAfterStop(sc, 'Could not stop it', '', noAnswer(e)); });
}
function noAnswer(e) { return !!e && e.code === 'KOLBO_HOST_TIMEOUT'; }
// Nothing was cancelled. silent: the app did not answer the Stop, so a status read that is
// still open will not be answered either. After an answer that read gets its own time again;
// its reply resumes the polling and leaves the reason on the card.
function resumeAfterStop(sc, what, why, silent) {
  cancelRequested = false;
  why = plainReason(why);
  renderStopButton(sc, what && (why ? what + ': ' + why : what + '. It may still be running.'));
  window.kolbo.notifySize();
  if (!pollInFlight) schedulePoll(sc);
  else if (silent) showSilentHost(sc);
  else watchForSilence(sc);
}

// found: a status check said so. A card that never saw the job run is an old one that was
// opened again, and the assistant must not hear about it each time.
var sawRunning = false;
function renderCancelled(creditsRefunded, found) {
  clearTimeout(pollTimer);
  setPhaseChip('Cancelled', false);
  var note = creditsRefunded ? ' ' + creditsRefunded + ' credits refunded.' : '';
  el('stage').innerHTML = '<div class="k-error">' + ICONS.x + ' Generation cancelled.' + esc(note) + '</div>';
  el('actions').innerHTML = '<button class="k-btn" id="retry-btn">' + ICONS.retry + ' Try Again</button>';
  once(el('retry-btn'), function () {
    var what = (state && TOOL_TITLES[state.tool]) || 'generation';
    return window.kolbo.sendMessage('Run that ' + what.toLowerCase() + ' again — I cancelled the previous one.');
  }, true);
  tellCancelled(note, found, '');
  window.kolbo.notifySize();
}
// Tell the model, so it does not go on to report the generation as running.
function tellCancelled(note, found, kept) {
  if (found && !sawRunning) return;
  var ids = (state && (state.generation_ids || [state.generation_id]).filter(Boolean).join(', ')) || '';
  tellModel((found ? 'Generation ' + ids + ' was cancelled.' : 'The user cancelled generation ' + ids + '.') + note + kept +
    ' Do not poll it or report it as in progress.');
}
// A stopped Creative Director set keeps the scenes it had finished: they are paid for.
function renderStopped(sc, st, creditsRefunded, found) {
  var scenes = [], ended = [], urls = [];
  (st.scenes || []).forEach(function (x) {
    var title = x.title || 'Scene ' + x.scene_number;
    var files = (x.image_urls || []).concat(x.video_urls || []);
    urls = urls.concat(files);
    if (files.length) scenes.push(Object.assign({}, x, { title: title }));
    // The server leaves a scene it never finished on "processing".
    else ended.push({ scene_number: x.scene_number, title: title, error: x.error, state: x.status === 'failed' ? 'failed' : 'cancelled' });
  });
  if (!scenes.length) return renderCancelled(creditsRefunded, found);
  state = Object.assign({}, sc, { phase: 'completed', kind: 'scenes', batch: true, scenes: scenes, ended: ended, urls: [] });
  cacheDone(state);
  renderResult(state);
  var note = creditsRefunded ? ' ' + creditsRefunded + ' credits refunded.' : '';
  el('refused').innerHTML = note && '<div>' + esc(note) + '</div>';
  tellCancelled(note, found, ' Finished before that:\\n' + urls.join('\\n') + '\\n');
  window.kolbo.notifySize();
}

// Poll ceilings so the card never spins forever. Losing widget-side tracking
// is not a generation failure: keep retries disabled because the paid server
// job may still complete.
var MAX_POLL_MS = 35 * 60 * 1000;
var MAX_POLL_ERRORS = 30;
var pollStart = 0, pollErrors = 0, refusals = 0;
// Count one failed check; true when it is time to stop. A refused check (no such
// generation, signed out) will be refused again, so three in a row are enough. A server
// or connection error may pass: keep trying, slower each time, up to MAX_POLL_ERRORS.
function shouldStopChecking(why, httpStatus) {
  var refused = [401, 403, 404].indexOf(httpStatus) !== -1 || /not found|KOLBO_AUTH_EXPIRED/i.test(why || '');
  refusals = refused ? refusals + 1 : 0;
  return ++pollErrors >= MAX_POLL_ERRORS || refusals >= 3;
}
function checkFailedText(why) {
  why = String(why || '').replace(/\\s*\\[[A-Z_]+\\]/g, '').trim().slice(0, 300);
  if (why && !/[.!?]$/.test(why)) why += '.';
  return why ? 'Kolbo could not check this generation. ' + why : 'Tracking paused. The generation may still be running.';
}
var pollInFlight = false;
var cancelRequested = false;   // set by the Stop button; freezes the poll loop

/* ---------- offscreen gate ----------
   The host mounts one of these iframes per generation, and re-delivers the
   ORIGINAL "submitted" (phase:generating) result on every conversation open —
   so a 50-generation session used to fire 50 status tools/call round trips plus
   50+ full-resolution media downloads before the user had scrolled to any of
   them. Hold the FIRST poll (and therefore every media request the result
   produces) until the card is actually on screen. Once a card has been seen it
   polls normally forever — a live generation the user scrolls away from still
   finishes and still reports back. */
var seen = false, whenSeenFns = [];
function releaseSeen() {
  if (seen) return;
  seen = true;
  var fns = whenSeenFns; whenSeenFns = [];
  fns.forEach(function (f) { try { f(); } catch (e) {} });
}
(function () {
  var card = document.querySelector('.k-card');
  if (!window.IntersectionObserver || !card) return releaseSeen();
  var fired = false;
  var io = new IntersectionObserver(function (entries) {
    fired = true;
    if (!entries.some(function (e) { return e.isIntersecting; })) return;
    io.disconnect();
    releaseSeen();
  // IO clips against ancestor frames, so this is true parent-viewport
  // visibility. rootMargin starts the work just before the card scrolls in.
  }, { rootMargin: '400px' });
  io.observe(card);
  // A host where IO never reports at all must not strand the card forever.
  setTimeout(function () { if (!fired) releaseSeen(); }, 8000);
})();

function schedulePoll(sc) {
  if (cancelRequested) return;
  if (!sc.generation_id && !(sc.generation_ids && sc.generation_ids.length) && !sc.status_args) return;
  if (!seen) { whenSeenFns.push(function () { schedulePoll(sc); }); return; }
  // Each poll is a QUICK status read (wait:false). Long server-side waits held
  // one host slot per card for up to 45s, and a chat with a dozen-plus live
  // cards (17 fired in one minute on 2026-10-22) left cards queued behind each
  // other on Generating while their images were done. Quick reads cost the
  // host nothing between polls whatever its concurrency. Cadence: 5s for the
  // first minute, 10s to five minutes, then 20s, plus jitter so many cards do
  // not fire in lockstep. Failures back off exponentially (capped at 30s).
  // Slower than 3/6/12s since 2026-10-29: ChatGPT shares ONE token across every
  // card, and a dozen live cards at 3s blew the 300/min credential limit, so
  // the host got 429 on the widget fetch and showed "Couldn't display".
  var age = pollStart ? Date.now() - pollStart : 0;
  var base = age < 60000 ? 5000 : age < 300000 ? 10000 : 20000;
  var delay = pollStart ? Math.min(base * Math.pow(2, pollErrors), 30000) + Math.floor(Math.random() * 1000) : 0;
  if (!pollStart) pollStart = Date.now();
  clearTimeout(pollTimer);
  pollTimer = setTimeout(function () { poll(sc); }, delay);
}
function poll(sc) {
  if (cancelRequested || pollInFlight) return;
  if (pollStart && (Date.now() - pollStart) > MAX_POLL_MS) {
    return renderTrackingIssue('This is still running longer than the tracking window. Do not retry it — any completed result will appear in your Kolbo library.');
  }
  var args = Object.assign({}, sc.status_args || { generation_id: sc.generation_id }, { wait: false });
  delete args.wait_seconds;
  // A set where only one prompt was accepted is one generation: the list form answers
  // in the set's shape, which has no state of its own and read as finished.
  if (args.generation_ids && args.generation_ids.length === 1) {
    args.generation_id = args.generation_ids[0];
    delete args.generation_ids;
  }
  pollInFlight = true;
  watchForSilence(sc);
  // A result may only choose between the two status reads. It names a tool that runs with
  // no click, so any other name (delete_media, transfer_project) must not reach the app.
  var tool = sc.poll_tool === 'get_creative_director_status' ? sc.poll_tool : 'get_generation_status';
  window.kolbo.callTool(tool, args).then(function (res) {
    pollInFlight = false;
    clearTimeout(silentTimer);
    hostAnswered(sc);
    if (cancelRequested || (state && (state.phase === 'completed' || state.phase === 'failed'))) return;
    var st = structured(res) || {};
    var stateName = st.state || st.phase || st.status;
    // A failed status CALL (tool error / not-found / {success:false}) is not a
    // generation state — count it toward the consecutive-error cap so a record
    // that can't be resolved errors out fast instead of polling forever.
    if ((res && res.isError) || st.success === false || (st.error && !stateName) || stateName === 'unknown') {
      var why = st.error || ((res && res.content) || []).map(function (c) { return c.text || ''; }).join(' ');
      if (shouldStopChecking(why, st.http_status)) return renderTrackingIssue(checkFailedText(why));
      return schedulePoll(sc);
    }
    // Batch (prompts[] fan-out): multi-id status shape { all_done, generations[] },
    // or the same data as items[] when it came via structuredContent.
    var gens = Array.isArray(st.generations) ? st.generations : itemsToGens(st.items);
    if (isBatch(sc) && gens) {
      return handleBatchStatus(sc, {
        all_done: st.all_done != null ? st.all_done : gens.every(function (g) { return isTerminal(g.state); }),
        generations: gens
      });
    }
    if (stateName === 'completed') {
      pollErrors = refusals = 0;
      var r = st.result || st;
      // A status result with no model (lipsync reports none) arrives as the
      // 'Generations' placeholder; merged as-is it wiped the submit-time chip.
      if (!r.model || r.model === 'Generations') {
        r = Object.assign({}, r, { model: sc.model, model_name: sc.model_name, model_icon: sc.model_icon });
      }

      var done = Object.assign({}, sc, r, {
        phase: 'completed',
        // r.tool is 'get_generation_status'; the card stays the tool that made it.
        tool: sc.tool || r.tool,
        settings: Object.assign({}, sc.settings || {}, r.settings || {}),
        urls: r.urls || st.urls || [],
        credits_used: st.credits_used != null ? st.credits_used : sc.credits_used,
        // Status structuredContent used to set open_url:undefined and wipe the
        // session deep-link the generating card already had.
        open_url: (sc && sc.open_url) || r.open_url,
        session_id: (sc && (sc.session_id || sc.sessionId)) || r.session_id || st.session_id,
        project_id: (sc && (sc.project_id || sc.projectId)) || r.project_id || st.project_id
      });
      state = done;
      cacheDone(done);
      el('credits').textContent = done.credits_used != null ? fmtCredits(done.credits_used) : '';
      renderResult(done);
      // Let the model know the outcome without it having to poll.
      try {
        var completedUrls = (done.urls || []).slice(), lost = '';
        (done.scenes || []).forEach(function (scene) {
          if (scene.status === 'failed') lost += '\\nScene ' + scene.scene_number + ' failed: ' + (scene.error || 'no reason given');
          completedUrls = completedUrls.concat(scene.image_urls || [], scene.video_urls || []);
        });
        window.kolbo.updateModelContext(
          'Generation ' + (sc.generation_id || '') + ' completed (' + (sc.tool || '') + ').' +
          '\\nOutput URLs:\\n' + completedUrls.join('\\n') + lost +
          (done.credits_used != null ? '\\nCredits used: ' + done.credits_used : ''));
      } catch (e) {}
    } else if (stateName === 'cancelled') {
      renderStopped(sc, st, st.credits_refunded, true);
    } else if (stateName === 'failed' || stateName === 'error') {
      var reason = st.error || 'Generation ' + stateName;
      renderError(reason);
      tellFailure(sc, 'Generation ' + (sc.generation_id || '') + ' did not finish: ' + reason + ' Do not poll it again.');
    } else {
      pollErrors = refusals = 0; // a valid in-progress response resets the failure streak
      sawRunning = true;
      trackingFound(sc);
      schedulePoll(sc);
    }
  }).catch(function (error) {
    pollInFlight = false;
    clearTimeout(silentTimer);
    if (cancelRequested || (state && (state.phase === 'completed' || state.phase === 'failed'))) return;
    if (++pollErrors >= MAX_POLL_ERRORS) return renderTrackingIssue('Tracking paused after repeated connection errors. The generation may still be running.');
    schedulePoll(sc);
  });
}

function tellModel(text) {
  try { window.kolbo.updateModelContext(text); } catch (e) {}
}

/* ---------- batch (prompts[] fan-out) ---------- */
// Each poll round resolves when every id has completed or its wait window
// closed (~3 min), so finished cells fill in per round while the rest keep
// their skeleton. When all_done the SAME grid is re-rendered from the resolved
// set — a batch is one grouped card end to end. It must NOT fall through to the
// scenes carousel: that collapses eight tiles into one big image plus a thumb
// strip, which is where the grouping (and the per-tile prompt caption) was lost.
function handleBatchStatus(sc, st) {
  var gens = st.generations || [];
  // Cells are laid out in submit order; match results by id, not position.
  var cellIndex = function (g, i) {
    var idx = sc.generation_ids ? sc.generation_ids.indexOf(g.generation_id) : -1;
    return idx < 0 ? i : idx;
  };
  // Before the finished tiles are filled: the grid has to be there again first.
  if (gens.some(function (g) { return g.state !== 'unknown'; })) trackingFound(sc);
  gens.forEach(function (g, i) {
    if (isTerminal(g.state)) fillBatchCell(sc, cellIndex(g, i), g);
  });
  var open = gens.filter(function (g) { return !isTerminal(g.state); });
  if (open.some(function (g) { return g.state !== 'unknown'; })) sawRunning = true;
  // Nothing left but ids that cannot be checked: give up on those, keep the rest.
  var lost = open.length && open.every(function (g) { return g.state === 'unknown'; });
  if (!lost) pollErrors = refusals = 0;
  if (lost ? !shouldStopChecking(open[0].error, open[0].http_status) : !st.all_done) return schedulePoll(sc);
  if (lost && !gens.some(function (g) { return g.state === 'completed'; })) return renderTrackingIssue(checkFailedText(open[0].error));

  var scenes = [], ended = [], credits = 0, haveCredits = false, allUrls = [];
  // get_generation_status resolves model_name/model_icon into EACH result
  // (addDisplayNames in generate.js) — sc is only the submit-time guess
  // (usually "Smart Select"). Every id in one batch ran the same model, so the
  // first resolved one is enough to replace the guess on the finished card.
  var resolved = {};
  gens.forEach(function (g, i) {
    var r = g.result || g;
    var urls = (r && r.urls) || [];
    var c = g.state !== 'completed' ? null : g.credits_used != null ? g.credits_used : (r.credits_used != null ? r.credits_used : null);
    if (c != null) { credits += c; haveCredits = true; }
    if (g.state !== 'completed' || !urls.length) {
      ended.push({ scene_number: cellIndex(g, i) + 1, title: capAt(sc, cellIndex(g, i)), state: g.state, error: g.error, generation_id: g.generation_id });
      return;
    }
    allUrls = allUrls.concat(urls);
    if (!resolved.model_name && r.model_name) {
      resolved.model = r.model;
      resolved.model_name = r.model_name;
      resolved.model_icon = r.model_icon;
    }
    // Same for the references actually used (reference_details from the
    // server) — every id in the batch shares one reference set.
    if (!resolved.reference_images && r.reference_images && r.reference_images.length) {
      resolved.reference_images = r.reference_images;
    }
    scenes.push({
      scene_number: cellIndex(g, i) + 1,
      title: capAt(sc, cellIndex(g, i)),
      image_urls: fileKind(urls[0], sc.kind) === 'video' ? [] : urls,
      video_urls: fileKind(urls[0], sc.kind) === 'video' ? urls : [],
      playback_urls: r.playback_urls,
      generation_id: g.generation_id
    });
  });
  var stopped = ended.filter(function (x) { return x.state === 'cancelled'; }).length;
  var unchecked = lost ? open.length : 0;
  // A transcript, a chat answer or MIDI: finished and paid for, only without a file to draw.
  var ready = ended.filter(function (x) { return x.state === 'completed'; });
  var failedCount = ended.length - stopped - unchecked - ready.length;
  var reason = ended.map(function (x) { return x.error; }).filter(Boolean)[0];
  if (!scenes.length && stopped === gens.length) return renderCancelled(0, true);
  if (!scenes.length && !ready.length) {
    var allFailed = (stopped ? failedCount + ' failed, ' + stopped + ' cancelled' : 'All ' + gens.length + ' generations failed') + (reason ? ': ' + reason : '');
    renderError(allFailed);
    if (!sc.generations) tellFailure(sc, allFailed + '\\nIds: ' + (sc.generation_ids || []).join(', ') + '. Do not poll them again.');
    return;
  }

  var done = Object.assign({}, sc, resolved, {
    phase: 'completed', kind: 'scenes', batch: true, scenes: scenes, ended: ended, urls: [],
    credits_used: haveCredits ? credits : sc.credits_used
  });
  state = done;
  if (!lost) cacheDone(done); // a reopened card checks the missing ones again
  el('credits').textContent = done.credits_used != null ? fmtCredits(done.credits_used) : '';
  renderResult(done);
  if (sc.generations) return; // arrived finished: the model already has these urls
  try {
    window.kolbo.updateModelContext(
      'Batch generation completed (' + (sc.tool || '') + '): ' + (scenes.length + ready.length) + ' of ' + gens.length + ' succeeded.' +
      (allUrls.length ? '\\nOutput URLs:\\n' + allUrls.join('\\n') : '') +
      (ready.length ? '\\nFinished without a media file (get_generation_status has the result): ' + ready.map(function (x) { return x.generation_id; }).join(', ') : '') +
      (failedCount ? '\\nFailed: ' + failedCount + (reason ? ' (' + reason + ')' : '') : '') +
      (stopped ? '\\nCancelled: ' + stopped : '') +
      (unchecked ? '\\nCould not be checked: ' + unchecked + (reason ? ' (' + reason + ')' : '') : '') +
      (haveCredits ? '\\nCredits used: ' + credits : ''));
  } catch (e) {}
}

// A tile that will never hold media says what happened, and why, in its place.
function endedTileHTML(st, error) {
  if (st === 'completed') return '<span class="k-gen-badge">' + ICONS.check + 'Ready</span>';
  return '<span class="k-gen-badge">' + ICONS.x + esc(st === 'cancelled' ? st : st === 'unknown' ? 'not checked' : 'failed') + '</span>' +
    (error ? '<span class="k-fail-why" dir="auto" title="' + esc(error) + '">' + esc(error) + '</span>' : '');
}

// One finished file in a grid, drawn as what it is.
// The controls attribute is not optional: this is a FINISHED result the user is meant to
// play, and without it a video tile was a muted poster until the whole set had finished.
function tileMediaHTML(kind, url, play, label, poster) {
  if (kind === 'video') return '<video class="k-cell-fill"' + playSrc(play || url, url) + (poster ? ' poster="' + esc(poster) + '"' : '') + ' controls playsinline preload="metadata"></video>';
  if (kind === 'audio') return '<div class="k-cell-fill k-cell-file"><audio src="' + esc(url) + '" controls preload="none"></audio></div>';
  if (kind === '3d') return '<div class="k-cell-fill k-cell-file">' + ICONS.cube + '</div>';
  return '<img class="k-cell-fill k-peek-hit" src="' + esc(url) + '" alt="" loading="lazy"' + OPENS + peekAttrs(url, 'image', label) + '>';
}

function fillBatchCell(sc, i, g) {
  var cell = el('stage').querySelector('[data-cell="' + i + '"]');
  if (!cell || cell.getAttribute('data-done')) return;
  var r = g.result || g;
  var u = (r.urls || [])[0];
  cell.setAttribute('data-done', '1');
  cell.classList.add('done');
  if (g.state === 'failed') cell.classList.add('fail');
  var cap = captionHTML(capAt(sc, i), sc.prompts && sc.prompts[i]);
  if (sc.prompts && sc.prompts[i]) cell.title = sc.prompts[i];
  cell.innerHTML = (g.state !== 'completed' || !u ? endedTileHTML(g.state, g.error)
    : tileMediaHTML(fileKind(u, sc.kind), u, playableAt(r, r.urls, 0), capAt(sc, i), r.thumbnail_url)) + cap;
  keepMasters();
  window.kolbo.notifySize();
}

/* ---------- results ---------- */
function renderResult(sc) {
  clearTimeout(pollTimer);

  // Repaint the chips: the generating phase only knew what the CALLER asked for
  // (often nothing → "Smart Select"). The completed status carries the model and
  // voice that actually ran, so the finished card must not keep the guess.
  renderChips(sc);
  setPhaseChip('', false);
  if (sc.batch && ((sc.scenes && sc.scenes.length) || (sc.ended && sc.ended.length))) return renderBatchGrid(sc);
  if (sc.kind === 'scenes' && sc.scenes && sc.scenes.length) return renderScenes(sc);
  var urls = preferKolbo(sc.urls || []);
  // Key the per-item grid on items[], not on kind === 'status': a host bridge
  // (Kolbo Code's shaped()) rewrites kind from the TOOL name before the payload
  // reaches this iframe, so a finished prompts[] batch arrived as kind:'image'
  // with eight completed items and no top-level urls — and painted
  // "No output received / Failed" over generations that had completed and billed.
  if (Array.isArray(sc.items) && sc.items.length && (sc.kind === 'status' || !urls.length)) return renderStatusGrid(sc);
  var kind = displayKind(Object.assign({}, sc, { urls: urls }));
  if (!urls.length) return renderError(sc.error || 'No output received');
  if (kind === 'image') renderImages(sc, urls);
  else if (kind === 'video') renderVideo(sc, urls);
  else if (kind === 'audio') renderAudio(sc, urls);
  else if (kind === '3d') render3d(sc, urls);
  else renderLinks(urls);
  renderActions(sc);
  window.kolbo.notifySize();
}

// A picture that opens full size, and the strip under it, work without a mouse too.
var OPENS = ' tabindex="0" role="button" aria-label="Open full size"';
el('stage').addEventListener('keydown', function (e) {
  if ((e.key !== 'Enter' && e.key !== ' ') || e.target.getAttribute('role') !== 'button') return;
  e.preventDefault(); // Space scrolls the chat
  e.target.click();
});
function thumbHTML(i, inner, title) {
  return '<button type="button" class="k-thumb' + (i === selected ? ' active' : '') + '" data-i="' + i + '" aria-pressed="' + (i === selected) + '"' +
    ' aria-label="Show result ' + (i + 1) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + inner + '</button>';
}

function renderImages(sc, urls) {
  selected = Math.min(selected, urls.length - 1);
  // If the host CSP still blocks the image, degrade to open-in-browser rows
  // instead of a broken empty viewer.
  var viewer = '<div class="k-viewer"><img id="main-img" loading="lazy" decoding="async" src="' + esc(urls[selected]) + '" alt=""' + OPENS + ' onerror="window.__imgFail && window.__imgFail()">' + dlBtnHTML(urls[selected]) + '</div>';
  window.__imgFail = function () {
    var look = displayKind({ urls: urls, tool: state && state.tool, kind: 'image' });
    if (look === 'video') renderVideo(state || { urls: urls }, urls);
    else renderLinks(urls);
    window.kolbo.notifySize();
  };
  var thumbs = '';
  if (urls.length > 1) {
    thumbs = '<div class="k-thumbs">' + urls.map(function (u, i) {
      return thumbHTML(i, '<img src="' + esc(u) + '" alt="" loading="lazy">');
    }).join('') + '</div>';
  }
  el('stage').innerHTML = viewer + thumbs;
  wireDlButtons(el('stage'));
  // Click → lightbox (host fullscreen when granted), paging through every result.
  el('main-img').onclick = function () {
    openPeek(state.urls[selected], 'image', '', { list: state.urls.map(function (u) { return { url: u, kind: 'image' }; }) });
  };
  Array.prototype.forEach.call(el('stage').querySelectorAll('.k-thumb'), function (t) {
    t.onclick = function () {
      selected = +t.getAttribute('data-i');
      el('main-img').src = state.urls[selected];
      // Keep the viewer's hover download pointing at the newly selected image.
      var dl = el('stage').querySelector('.k-viewer .k-dl');
      if (dl) dl.setAttribute('data-dl', state.urls[selected]);
      Array.prototype.forEach.call(el('stage').querySelectorAll('.k-thumb'), function (x) { x.classList.remove('active'); x.setAttribute('aria-pressed', 'false'); });
      t.classList.add('active');
      t.setAttribute('aria-pressed', 'true');
    };
  });
}

/**
 * The url to PLAY, which is not always the url to DOWNLOAD.
 *
 * Seedance 2.5 at 1080p returns HEVC Main 10 (10-bit). Chrome and Edge decode HEVC in
 * hardware only — with no software fallback — and Firefox on Windows not at all, so the
 * widget showed a black frame with sound. The API therefore returns playback_urls
 * alongside urls whenever it had to build an H.264 proxy.
 *
 * urls stays the MASTER and is what every download button must keep using: handing
 * someone the 8-bit proxy for a file they paid the 1080p multiplier for is a silent
 * quality downgrade. Backend: kolbo-api/src/services/webPlaybackProxy.js
 */
function playableAt(src, urls, i) {
  var proxies = (src && src.playback_urls) || [];
  return proxies[i] || (urls || [])[i];
}
// src plus, when that is only the copy, the master the lightbox must download.
function playSrc(play, master) {
  return ' src="' + esc(play) + '"' + (master && play !== master ? ' data-master="' + esc(master) + '"' : '');
}
// The shared player (html.js, added by an observer) builds each tile's expand button from
// the video's src; hand it the master, once it is there.
function keepMasters() {
  setTimeout(function () {
    Array.prototype.forEach.call(el('stage').querySelectorAll('video[data-master]'), function (v) {
      var exp = v.parentNode.querySelector('.k-vexp');
      if (exp) exp.setAttribute('data-peek-dl', v.getAttribute('data-master'));
    });
  }, 0);
}
// The copy is made AFTER a generation completes, so a card that finished first does not
// have it. When the master turns out not to play here (html.js marks it), look once more:
// play the copy if there is one by now, else leave the "cannot play" note.
function playCopyWhenNeeded(v, gid, master, i, keep) {
  if (!v || !gid || !window.MutationObserver) return;
  var watch = new MutationObserver(function () {
    if (!v.getAttribute('data-unplayable')) return;
    watch.disconnect();
    window.kolbo.callTool('get_generation_status', { generation_id: gid, wait: false }).then(function (res) {
      var copies = (structured(res) || {}).playback_urls;
      if (!copies || !copies[i]) return;
      keep(copies);
      cacheDone(state);
      var box = v.parentNode, note = box && box.querySelector('.k-vnote');
      if (note) box.removeChild(note);
      v.removeAttribute('data-unplayable');
      v.setAttribute('src', copies[i]);
      var exp = v.id === 'main-video' ? el('pl-expand') : box && box.querySelector('.k-vexp');
      if (exp) { exp.setAttribute('data-peek', copies[i]); exp.setAttribute('data-peek-dl', master); }
      window.kolbo.notifySize();
    }).catch(function () {});
  });
  watch.observe(v, { attributes: true, attributeFilter: ['data-unplayable'] });
}

function renderVideo(sc, urls) {
  // preload="none" behind a poster: the card shows the still until the user
  // hits play, instead of pulling the video header on mount.
  // PLAY the proxy when there is one; the download button below keeps urls[0] (master).
  // No native controls: the host iframe cannot honour them (fullscreen is dead) and
  // they cannot be styled. The bar below is ours: thick track, a clear playhead.
  var at = Math.max(0, (sc.urls || []).indexOf(urls[0]));
  var src = playableAt(sc, sc.urls || urls, at);
  el('stage').innerHTML = '<div class="k-viewer"><video id="main-video"' + playSrc(src, urls[0]) +
    (sc.thumbnail_url ? ' poster="' + esc(sc.thumbnail_url) + '" preload="none"' : ' preload="metadata"') + ' playsinline></video>' +
    dlBtnHTML(urls[0]) + '</div>' +
    '<div class="k-player" id="player">' +
    '<button type="button" class="k-pbtn" id="pl-play" aria-label="Play">' + ICONS.play + '</button>' +
    '<div class="k-track" id="pl-track" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
    '<div class="k-track-fill" id="pl-fill"></div><div class="k-track-head" id="pl-head"></div></div>' +
    '<span class="k-ptime" id="pl-time">0:00 / 0:00</span>' +
    '<button type="button" class="k-pbtn" id="pl-mute" aria-label="Mute">' + ICONS.sound + '</button>' +
    '<button type="button" class="k-pbtn" id="pl-expand" aria-label="Expand video"' + peekAttrs(src, 'video', sc.title || '') + ' data-peek-dl="' + esc(urls[0]) + '">' + ICONS.expand + '</button>' +
    '</div>';
  wireDlButtons(el('stage'));
  wirePlayer(el('main-video'));
  if (src === urls[0]) playCopyWhenNeeded(el('main-video'), sc.generation_id || (sc.items && sc.items[0] && sc.items[0].id), urls[0], at, function (copies) { sc.playback_urls = copies; });
}
function fmtClock(t) {
  t = isFinite(t) ? Math.max(0, Math.floor(t)) : 0;
  return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2);
}
function wirePlayer(v) {
  var play = el('pl-play'), track = el('pl-track'), fill = el('pl-fill'), head = el('pl-head');
  var time = el('pl-time'), mute = el('pl-mute'), expand = el('pl-expand');
  if (!v || !play || !track) return;
  function paint() {
    var d = v.duration, p = d > 0 ? Math.min(1, v.currentTime / d) : 0;
    fill.style.width = (p * 100) + '%';
    head.style.left = (p * 100) + '%';
    track.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    time.textContent = fmtClock(v.currentTime) + ' / ' + fmtClock(d);
  }
  function icon() { play.innerHTML = v.paused ? ICONS.play : ICONS.pause; play.setAttribute('aria-label', v.paused ? 'Play' : 'Pause'); }
  function toggle() { if (v.paused) { var r = v.play(); if (r && r.catch) r.catch(function () {}); } else v.pause(); }
  play.onclick = toggle;
  v.onclick = toggle;
  v.onplay = v.onpause = v.onended = icon;
  v.ontimeupdate = v.onloadedmetadata = v.ondurationchange = paint;
  mute.onclick = function () { v.muted = !v.muted; mute.innerHTML = v.muted ? ICONS.mute : ICONS.sound; };
  expand.addEventListener('pointerdown', function () { expand.setAttribute('data-peek-time', String(v.currentTime || 0)); });
  function seekTo(e) {
    var r = track.getBoundingClientRect();
    var p = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
    if (v.duration > 0) { v.currentTime = p * v.duration; paint(); }
  }
  track.onpointerdown = function (e) {
    e.preventDefault();
    try { track.setPointerCapture(e.pointerId); } catch (x) {}
    track.classList.add('drag');
    seekTo(e);
    track.onpointermove = seekTo;
    track.onpointerup = track.onpointercancel = function () { track.classList.remove('drag'); track.onpointermove = null; };
  };
  track.onkeydown = function (e) {
    if (e.key === 'ArrowRight') { v.currentTime = Math.min(v.duration || 0, v.currentTime + 5); paint(); }
    else if (e.key === 'ArrowLeft') { v.currentTime = Math.max(0, v.currentTime - 5); paint(); }
    else if (e.key === ' ') { e.preventDefault(); toggle(); }
  };
  guardPlayback(v);
  paint(); icon();
}

function renderAudio(sc, urls) {
  var placeholder = sc.tool === 'generate_speech' ? ICONS.mic : ICONS.audio;
  el('stage').innerHTML = urls.map(function (u, i) {
    var track = (sc.tracks && sc.tracks[i]) || {};
    var titleBase = track.title || sc.title || (TOOL_TITLES[sc.tool] || 'Audio');
    var title = titleBase + (urls.length > 1 ? ' — Track ' + (i + 1) : '');
    var duration = track.duration != null ? track.duration : sc.duration;
    // The voice's own portrait is the artwork for speech — a generic note glyph
    // told the user nothing about the one thing that defines the take.
    var artwork = track.thumbnail_url || sc.thumbnail_url || sc.voice_thumbnail;
    return '<div class="k-audio-row k-generated-audio">' +
      (artwork ? '<img class="k-audio-art" src="' + esc(artwork) + '" alt="" loading="lazy">' :
        '<div class="k-audio-art k-audio-placeholder">' + placeholder + '</div>') +
      '<div class="k-audio-meta"><div class="k-audio-title" dir="auto">' + esc(title) + '</div>' +
      // Voice FIRST where there is one — on a speech row, who is speaking is the
      // thing that defines the take; the engine is secondary. Resolved names
      // only: a per-track model field is the raw id, and every track in one
      // generation came from the same model anyway.
      '<div class="k-audio-sub">' +
      [voiceLabel(sc), modelLabel(sc) || track.model, duration ? fmtDur(duration) : '']
        .filter(Boolean).map(esc).join(' · ') + '</div></div>' +
      '<button class="k-btn k-audio-download" data-audio-download="' + esc(u) +
      '" aria-label="Download ' + esc(title) + '">' + ICONS.download + ' Download</button>' +
      '<audio class="k-audio-player" src="' + esc(u) + '" controls preload="none" aria-label="Play ' +
      esc(title) + '"></audio></div>';
  }).join('');
  // A dead cover falls back to the glyph so the row keeps its layout.
  Array.prototype.forEach.call(el('stage').querySelectorAll('img.k-audio-art'), function (img) {
    img.onerror = function () {
      var glyph = document.createElement('div');
      glyph.className = 'k-audio-art k-audio-placeholder';
      glyph.innerHTML = placeholder;
      img.parentNode.replaceChild(glyph, img);
    };
  });
  Array.prototype.forEach.call(el('stage').querySelectorAll('[data-audio-download]'), function (b) {
    once(b, function () { return window.kolbo.openLink(downloadUrl(b.getAttribute('data-audio-download'))); });
  });
  var players = el('stage').querySelectorAll('.k-audio-player');
  Array.prototype.forEach.call(players, function (player) {
    player.addEventListener('play', function () {
      Array.prototype.forEach.call(players, function (other) {
        if (other !== player) other.pause();
      });
    });
  });
}

// Interactive 3D: Google's <model-viewer> (GLB/glTF only), loaded on demand so
// no other card pays for it. The GLB is fetched through the api.kolbo.ai
// download proxy: the media buckets send no CORS headers, so a direct fetch
// from the sandboxed iframe is blocked. Any failure (script blocked by a host
// CSP, no WebGL, fetch refused) keeps the thumbnail poster, so the card is
// never worse than the old still image.
var MODEL_VIEWER_SRC = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js';
var modelViewerLoad = null;
function loadModelViewer() {
  if (window.customElements && customElements.get('model-viewer')) return Promise.resolve(true);
  if (!modelViewerLoad) {
    modelViewerLoad = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.type = 'module';
      s.src = MODEL_VIEWER_SRC;
      s.onload = function () { resolve(!!(window.customElements && customElements.get('model-viewer'))); };
      s.onerror = function () { modelViewerLoad = null; resolve(false); };
      document.head.appendChild(s);
    });
  }
  return modelViewerLoad;
}
function extOf(u) {
  var m = String(u || '').split('?')[0].match(/\\.(\\w+)$/);
  return m ? m[1].toLowerCase() : '';
}
function render3d(sc, urls) {
  var seen = {};
  var files = urls.filter(function (u) { if (!u || seen[u]) return false; seen[u] = 1; return true; });
  var glb = files.filter(function (u) { return /^(glb|gltf)$/.test(extOf(u)); })[0];
  var poster = sc.thumbnail_url || '';
  var view = glb
    ? '<div class="k-viewer k-3d"><model-viewer camera-controls auto-rotate touch-action="pan-y" shadow-intensity="0.8" exposure="1" interaction-prompt="none" ' +
        'alt="3D model"' + (poster ? ' poster="' + esc(poster) + '"' : '') + '></model-viewer>' +
        (poster ? '<img class="k-3d-poster" src="' + esc(poster) + '" alt="" loading="lazy">' : '<div class="k-3d-poster k-3d-glyph">' + ICONS.cube + '</div>') +
        '<span class="k-3d-hint">Drag to rotate</span></div>'
    : (poster ? '<div class="k-viewer"><img src="' + esc(poster) + '" alt="" loading="lazy"></div>' : '');
  var formats = files.map(function (u) {
    var ext = extOf(u) || 'file';
    return '<button class="k-btn k-3d-fmt" data-url="' + esc(u) + '">' + ICONS.download + ' ' + esc(ext.toUpperCase()) + '</button>';
  }).join('');
  el('stage').innerHTML = view + (formats ? '<div class="k-3d-formats">' + formats + '</div>' : '');
  Array.prototype.forEach.call(el('stage').querySelectorAll('.k-btn[data-url]'), function (b) {
    once(b, function () { return window.kolbo.openLink(downloadUrl(b.getAttribute('data-url'))); });
  });
  if (!glb) return;
  var box = el('stage').querySelector('.k-3d');
  var mv = box.querySelector('model-viewer');
  loadModelViewer().then(function (ok) {
    if (!ok || !mv.isConnected) return;
    mv.addEventListener('load', function () { box.classList.add('k-3d-ready'); window.kolbo.notifySize(); });
    mv.addEventListener('error', function () { box.classList.remove('k-3d-ready'); });
    mv.setAttribute('src', downloadUrl(glb));
  });
}

function renderLinks(urls) {
  el('stage').innerHTML = urls.map(function (u) {
    return '<div class="k-audio-row"><div class="k-audio-meta"><div class="k-audio-title" style="word-break:break-all">' + esc(u) + '</div></div>' +
      '<button class="k-btn" data-url="' + esc(u) + '">Open</button></div>';
  }).join('');
  Array.prototype.forEach.call(el('stage').querySelectorAll('.k-btn[data-url]'), function (b) {
    once(b, function () { return window.kolbo.openLink(b.getAttribute('data-url')); });
  });
}

// Small hover download button attached to a media cell (per-item downloads —
// batch grids and CD scenes have no single "current" url for the action row).
function dlBtnHTML(u) {
  // Download only. The "attach to prompt" button that sat beside it was
  // removed: no host (claude.ai, ChatGPT, Claude Code, Kolbo Code) reliably
  // put the media into the composer, so it read as a dead upload button.
  return '<button class="k-dl" data-dl="' + esc(u) + '" title="Download" aria-label="Download">' + ICONS.download + '</button>';
}
function wireDlButtons(root) {
  Array.prototype.forEach.call((root || document).querySelectorAll('.k-dl[data-dl]'), function (b) {
    once(b, function () { return window.kolbo.openLink(downloadUrl(b.getAttribute('data-dl'))); });
  });
}

// CD scenes render as the SAME viewer+thumbnail carousel as image batches —
// a stacked column of full-size scenes buried the card (and the chat).
function sceneItems(sc) {
  var items = [];
  (sc.scenes || []).forEach(function (scene) {
    // Batch sets carry the raw user prompt as title — no "Scene N" framing.
    var label = sc.batch
      ? (capAt(sc, scene.scene_number - 1) || scene.title || 'Prompt ' + scene.scene_number)
      : 'Scene ' + scene.scene_number + (scene.title ? ' — ' + scene.title : '');
    (scene.image_urls || []).forEach(function (u) { items.push({ url: u, type: fileKind(u, sc.kind), label: label, n: scene.scene_number }); });
    (scene.video_urls || []).forEach(function (u, i) { items.push({ url: u, play: playableAt(scene, scene.video_urls, i), at: i, scene: scene, type: 'video', label: label, n: scene.scene_number }); });
  });
  return items;
}

// Batch (prompts[] fan-out) result: the SAME tile grid the generating phase
// showed, each tile still captioned with the prompt that produced it. Downloads
// are per-tile (a batch has no single "current" url); click a tile to focus it.
function renderBatchGrid(sc) {
  // What is missing, live and in a chat that was opened again.
  var ended = (sc.ended || []).map(function (x) {
    return x.state === 'unknown' ? 'not checked' : x.state === 'cancelled' || x.state === 'completed' ? x.state : 'failed';
  });
  setPhaseChip(['failed', 'cancelled', 'not checked'].map(function (what) {
    var n = ended.filter(function (st) { return st === what; }).length;
    return n && n + ' ' + what;
  }).filter(Boolean).join(', '), false);
  var items = sceneItems(sc);
  var type = widestKind(items.map(function (it) { return it.type; }));
  var shape = type === 'video' ? 'video' : 'square';
  // The ones that did not make it keep their place in the grid.
  items = items.concat((sc.ended || []).map(function (x) {
    return { ended: x.state || 'failed', error: x.error, label: capAt(sc, x.scene_number - 1) || x.title, n: x.scene_number };
  })).sort(function (a, b) { return a.n - b.n; });
  if (!items.length) return renderError('No completed results received');
  el('stage').innerHTML = '<div class="k-gen-grid n' + gridCols(items.length, type) + '">' +
    items.map(function (it, i) {
      var cap = captionHTML(it.label);
      if (it.ended) return '<div class="k-skel done ' + (it.ended === 'cancelled' || it.ended === 'completed' ? '' : 'fail ') + shape + '">' + endedTileHTML(it.ended, it.error) + cap + '</div>';
      return '<div class="k-skel done ' + shape + '" data-focus="' + i + '"' +
        (it.label ? ' title="' + esc(it.label) + '"' : '') + '>' +
        tileMediaHTML(it.type, it.url, it.play, it.label) +
        cap + dlBtnHTML(it.url) + '</div>';
    }).join('') + '</div>';
  keepMasters();
  items.forEach(function (it, i) {
    if (it.type !== 'video' || it.play !== it.url) return;
    playCopyWhenNeeded(el('stage').querySelector('[data-focus="' + i + '"] video'), it.scene.generation_id, it.url, it.at, function (copies) { it.scene.playback_urls = copies; });
  });
  wireDlButtons(el('stage'));
  renderActions(sc);
  window.kolbo.notifySize();
}

// get_generation_status checking SEVERAL ids in one call (the "run these N
// generations in parallel, then check on all of them" pattern). Each item is
// independently image/video/audio and independently pending/completed/failed
// — a single generation-in-progress tile grid can't express that. Completed
// items get a real thumbnail (same tile markup as renderBatchGrid, so the two
// grids read as one visual language); pending/failed items get the same
// spinner/error badge language renderGenerating/renderError already use, so
// nothing here is a new visual pattern, only a new combination of them.
function renderStatusGrid(sc) {
  var items = sc.items;
  if (!items.length) return renderError('No results');
  // Classify by extension, same as every other reference/thumb in this file —
  // the tool only knows a url came back, not what kind it is. Done up front
  // because the COLUMN COUNT depends on it: this grid used to hardcode
  // Math.min(items.length, 4) and so put videos 3-4 up, where gridCols caps
  // them at 2 everywhere else.
  items.forEach(function (it) {
    if (it.state === 'completed' && it.url) it.kind = fileKind(it.url, 'image');
  });
  // n1 is the canvas of a running job, with the prompt and the chips written over it. One
  // finished tile has its own label, so the chips stay below it.
  var lone = items.length === 1 && isTerminal(items[0].state);
  el('stage').innerHTML = '<div class="' + (lone ? 'k-gen-grid one' : 'k-gen-grid n' + gridCols(items.length, widestKind(items.map(function (it) { return it.kind; })))) + '">' +
    items.map(function (it, i) {
      var cap = captionHTML(it.title);
      if (it.state === 'completed' && it.url) {
        var shape = it.kind === 'video' ? 'video' : 'square';
        return '<div class="k-skel done ' + shape + '" data-focus="' + i + '"' +
          (it.title ? ' title="' + esc(it.title) + '"' : '') + '>' +
          tileMediaHTML(it.kind, it.url, playableAt(it, [it.url], 0), it.title) +
          cap + dlBtnHTML(it.url) + '</div>';
      }
      // MIDI, a chat answer or a transcript: finished, with nothing to draw here.
      if (it.state === 'completed') {
        return '<div class="k-skel done square">' + endedTileHTML(it.state) + cap + '</div>';
      }
      if (it.state === 'failed' || it.state === 'cancelled') {
        return '<div class="k-skel done ' + (it.state === 'failed' ? 'fail ' : '') + 'square">' + endedTileHTML(it.state, it.error) + cap + '</div>';
      }
      return '<div class="k-skel square"><span class="k-gen-badge"><span class="k-spin"></span>' + esc(it.state || 'processing') + '</span>' + cap + '</div>';
    }).join('') + '</div>';
  keepMasters();
  wireDlButtons(el('stage'));
  renderActions(sc);
  window.kolbo.notifySize();
}

function renderScenes(sc) {
  var items = sceneItems(sc);
  if (!items.length) return renderError('No completed scenes received');
  selected = Math.min(selected, items.length - 1);
  var it = items[selected];
  var mediaHtml = it.type === 'video'
    ? '<video id="scene-main" src="' + esc(it.url) + '" controls playsinline></video>'
    : '<img id="scene-main" loading="lazy" decoding="async" src="' + esc(it.url) + '" alt="" style="cursor:zoom-in"' + OPENS + '>';
  var thumbs = '<div class="k-thumbs">' + items.map(function (t, i) {
    var inner = t.type === 'video'
      ? '<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:rgba(255,255,255,0.06);font-size:22px">' + ICONS.play + '</span>'
      : '<img src="' + esc(t.url) + '" alt="" loading="lazy">';
    return thumbHTML(i, inner, t.label);
  }).join('') + '</div>';
  el('stage').innerHTML =
    '<div class="k-viewer">' + mediaHtml + dlBtnHTML(it.url) + '</div>' +
    '<div class="k-caption" id="scene-cap" dir="auto">' + esc(it.label) + '</div>' +
    thumbs;
  makeExpandable(el('scene-cap'), it.label);
  wireDlButtons(el('stage'));
  if (it.type === 'image') {
    el('scene-main').onclick = function () {
      openPeek(it.url, 'image', it.label, { list: items.map(function (x) { return { url: x.url, kind: x.type === 'video' ? 'video' : 'image', cap: x.label }; }) });
    };
  }
  Array.prototype.forEach.call(el('stage').querySelectorAll('.k-thumb'), function (t) {
    t.onclick = function () {
      selected = +t.getAttribute('data-i');
      renderScenes(sc);
      // The strip was drawn anew: keep the keyboard on the one that was chosen.
      var on = el('stage').querySelector('.k-thumb.active');
      if (on) on.focus({ preventScroll: true });
      window.kolbo.notifySize();
    };
  });
  renderActions(sc);
}

function renderError(msg) {
  clearTimeout(pollTimer);
  el('card').classList.remove('k-done', 'k-details');

  // Asking again cannot help here. No link either: this app shows no prices (see _shared.js).
  var broke = !!state && state.code === 'INSUFFICIENT_CREDITS';
  setPhaseChip(broke ? 'Not enough credits' : 'Failed', false);
  el('stage').innerHTML = '<div class="k-error" dir="auto">' + ICONS.warn + ' ' + esc(msg) + '</div>';
  el('actions').innerHTML = broke ? '' : '<button class="k-btn" id="retry-btn">' + ICONS.retry + ' Try Again</button>';
  once(el('retry-btn'), function () {
    var what = (state && TOOL_TITLES[state.tool]) || 'generation';
    return window.kolbo.sendMessage('Please retry that ' + what.toLowerCase() + ' — it failed with: ' + msg);
  }, true);
  window.kolbo.notifySize();
}

// Out of credits. The server answers with the plans payload, but apps mount the card
// the TOOL declares, which is this one: without this it span on Generating forever.
function renderOutOfCredits(sc) {
  state = sc;
  setPhaseChip('Out of credits', false);
  var why = plainReason(sc.error) || 'Your account does not have enough Kolbo credits.';
  el('stage').innerHTML = '<div class="k-error" dir="auto">' + ICONS.warn + ' ' + esc(why + ' Nothing was generated or charged.') + '</div>';
  var url = sc.pack_url || sc.pricing_url;
  el('actions').innerHTML = url ? '<button class="k-btn primary" id="credits-btn">Get credits ' + ICONS.open + '</button>' : '';
  once(el('credits-btn'), function () { return window.kolbo.openLink(url); });
  window.kolbo.notifySize();
}

// Sent, but never answered: there is no id to check, and it may well be running. The error
// itself is written for the assistant, which has it too.
function renderUnconfirmed() {
  setPhaseChip('Not confirmed', false);
  el('stage').innerHTML = '<div class="k-error">' + ICONS.clock + ' Kolbo did not confirm this request. It may still be running. Look in Kolbo before you try again.</div>';
  el('actions').innerHTML = '<button class="k-btn primary" id="tracking-open">Open in Kolbo ' + ICONS.open + '</button>';
  once(el('tracking-open'), function () {
    var route = OPEN_ROUTES[originTool];
    return window.kolbo.openLink(route ? toolPage(route) : 'https://app.kolbo.ai');
  });
  window.kolbo.notifySize();
}

function renderTrackingIssue(msg) {
  clearTimeout(pollTimer);
  trackingLost = true;
  setPhaseChip('Tracking paused', false);
  el('stage').innerHTML = '<div class="k-error" dir="auto">' + ICONS.clock + ' ' + esc(msg) + '</div>';
  el('actions').innerHTML = '<button class="k-btn primary" id="status-btn">' + ICONS.clock + ' Check status</button>' +
    '<button class="k-btn ghost" id="tracking-open">Open in Kolbo ' + ICONS.open + '</button>';
  // Resume tracking in place: the card re-checks the SAME generation ids
  // (never a resubmit). A chat message alone left the card red even after
  // the agent learned the job had finished.
  el('status-btn').onclick = function () {
    if (!state) return;
    pollErrors = refusals = 0; pollStart = 0;
    setPhaseChip('Checking', true);
    schedulePoll(state);
  };
  once(el('tracking-open'), function () { return openInKolbo(state); });
  window.kolbo.notifySize();
}


function setPhaseChip(text, spinning) {
  var c = el('phase-chip');
  if (!text) { c.style.display = 'none'; return; }
  c.style.display = '';
  c.setAttribute('data-bad', /fail|out of|not enough/i.test(text) ? '1' : '');
  c.innerHTML = (spinning ? '<span class="k-spin"></span>' : '') + esc(text);
}

/* ---------- actions ---------- */
function currentUrl() {
  return (state.urls && state.urls[state.kind === 'image' ? selected : 0]) || '';
}

// Everything the assistant needs to make it again. A long chat holds many results, so the
// ids say which one is meant, and a set says all its prompts.
function recreateText(sc) {
  var s = sc.settings || {};
  var ids = isBatch(sc) ? sc.generation_ids : [sc.generation_id].filter(Boolean);
  var prompts = (sc.prompts || []).map(function (p, i) {
    p = String(p || '');
    return p && '\\n' + (i + 1) + '. ' + (p.length > 1000 ? p.slice(0, 999) + '…' : p);
  }).join('');
  var line = function (name, value) { return value ? '\\n' + name + ': ' + value : ''; };
  return 'Recreate this with the same settings' +
    line('Operation', s.mode) +
    line('Model', sc.model !== 'Generations' && sc.model) +
    line('Resolution', s.resolution) + line('Aspect ratio', s.aspect_ratio) +
    line('Duration', s.duration && (isNaN(s.duration) ? s.duration : s.duration + ' seconds')) +
    (prompts ? '\\nPrompts:' + prompts : line('Prompt', sc.prompt)) +
    line(ids.length > 1 ? 'Generation ids' : 'Generation id', ids.join(', ')) +
    '\\n(from the ' + (TOOL_TITLES[sc.tool] || 'generation') + ' widget)';
}

function renderActions(sc) {
  var a = [];
  var hasSingleUrl = !!(sc.urls && sc.urls.length);
  if (sc.kind === 'image') {
    a.push('<button class="k-btn primary" id="btn-animate">' + ICONS.video + ' Animate</button>');
    a.push('<button class="k-btn" id="btn-edit">' + ICONS.edit + ' Edit</button>');
  }
  if (sc.kind === 'video') {
    a.push('<button class="k-btn primary" id="btn-download">' + ICONS.download + ' Download</button>');
  } else if (hasSingleUrl && sc.kind !== 'audio' && sc.kind !== '3d') {
    // Scenes (Creative Director) have no single "current" url — per-item hover
    // download buttons cover them instead. Audio has a visible download button
    // on every track so multi-output generations never download only track 1.
    a.push('<button class="k-btn" id="btn-download">' + ICONS.download + ' Download</button>');
  }
  a.push('<button class="k-btn" id="btn-recreate">' + ICONS.retry + ' Recreate</button>');
  a.push('<button class="k-btn ghost" id="btn-open">Open in Kolbo ' + ICONS.open + '</button>');
  el('actions').innerHTML = a.join('');

  once(el('btn-download'), function () { return window.kolbo.openLink(downloadUrl(currentUrl())); });
  once(el('btn-open'), function () { return openInKolbo(state); });
  once(el('btn-recreate'), function () { return window.kolbo.sendMessage(recreateText(state)); }, true);
  bind('btn-animate', function () {
    openPromptRow('Describe the motion (optional)…', function (text) {
      return window.kolbo.sendMessage('Animate this image into a short video' +
        '\\n🎬 Reference image: ' + currentUrl() +
        '\\nModel: pick a specific image-to-video model that best fits this image (do NOT use Smart Select / auto)' +
        (text ? '\\nMotion prompt: ' + text : '\\nMotion prompt: subtle cinematic motion, slow push-in'));
    });
  });
  bind('btn-edit', function () {
    openPromptRow('Describe the edit — e.g. "make the background a beach at sunset"…', function (text) {
      if (!text) return;
      return window.kolbo.sendMessage('Edit this image' +
        '\\n🖼 Reference image: ' + currentUrl() +
        '\\nEdit instruction: ' + text);
    });
  });
}
function bind(id, fn) { var b = el(id); if (b) b.onclick = fn; }

function openPromptRow(placeholder, onSend) {
  var row = el('prompt-row');
  row.classList.add('open');
  var input = el('action-input');
  input.placeholder = placeholder;
  input.value = '';
  input.focus();
  el('action-send').onclick = function () {
    row.classList.remove('open');
    // The app did not take it: what was typed is still there to send again or copy.
    Promise.resolve(onSend(input.value.trim())).catch(function () { row.classList.add('open'); window.kolbo.notifySize(); });
  };
  input.onkeydown = function (e) { if (e.key === 'Enter') el('action-send').onclick(); };
  el('action-cancel').onclick = function () { row.classList.remove('open'); };
  window.kolbo.notifySize();
}

/* ---------- pre-result "Preparing" state ----------
   The host mounts this iframe as soon as the tool is CALLED; the result can
   take many seconds (model resolution, file upload, submit). Show a live
   shell immediately instead of a blank card. */
// Which tool args carry a reference the browser can actually load. The kind
// here is only a FALLBACK: refKind() still lets the file extension win, exactly
// like the result path, so a .mp4 handed to the files arg renders as video.
var PRE_IMAGE_KEYS = ['source_images', 'reference_images', 'image_url', 'mask_image_url',
  'additional_images', 'first_frame', 'last_frame', 'seed_reference_image_url',
  'elements', 'files', 'keyframes', 'source', 'first_frame_url', 'last_frame_url',
  'texture_image_url', 'background_reference_image'];
var PRE_VIDEO_KEYS = ['source_video', 'video_url', 'mask_video_url', 'reference_videos'];
var PRE_AUDIO_KEYS = ['audio', 'audio_url', 'reference_audio_urls', 'reference_audios', 'seed_reference_audio_urls'];

// The card mounts the moment the tool is CALLED, so the only thing it knows is
// the raw tool input — and for an edit/elements call the submit that follows is
// the LONGEST wait on the card (local files are re-hosted first). Map the input
// onto the same shape renderChips already reads for a server payload so the
// references, DNA count and settings are on screen immediately instead of after
// a minute of blank skeleton.
// Deliberately NOT shown here: model, voice, DNA and moodboard NAMES. Those are
// resolved server-side and arrive with the result (which overwrites all of
// this) — rendering the raw identifier the caller passed would put an id on the
// card, which is never allowed.
function preRefSc(toolName, a) {
  var img = [], vid = [], aud = [], local = [];
  var take = function (v, bucket) {
    if (typeof v === 'string') {
      // http(s) only — an absolute local path is not loadable from the iframe,
      // so it is shown by file name instead (see referenceHTML).
      if (/^https?:/i.test(v)) { if (bucket.indexOf(v) < 0) bucket.push(v); }
      else if (/^(?:[a-z]:[\\\\/]|\\/|~[\\\\/]|file:)/i.test(v)) {
        var name = v.split(/[\\\\/]/).pop() || v;
        if (local.indexOf(name) < 0) local.push(name);
      }
      return;
    }
    if (Array.isArray(v)) {
      v.forEach(function (item) {
        take(typeof item === 'string' ? item : (item && (item.image_url || item.url)), bucket);
      });
    }
  };
  PRE_IMAGE_KEYS.forEach(function (k) { take(a[k], img); });
  PRE_VIDEO_KEYS.forEach(function (k) { take(a[k], vid); });
  PRE_AUDIO_KEYS.forEach(function (k) { take(a[k], aud); });
  return {
    tool: toolName,
    is_draft: typeof a.draft === 'boolean' ? a.draft : /-draft$/i.test(String(a.model || '')) ? true : undefined,
    kind: kindFromTool(toolName, null),
    count: a.num_images || (Array.isArray(a.prompts) ? a.prompts.length : 1),
    reference_images: img,
    reference_videos: vid,
    reference_audio: aud,
    local_references: local,
    settings: withSpeech({
      duration: a.duration,
      resolution: a.draft === true ? '480p-draft' : a.draft === false ? String(a.resolution || '').replace(/-draft$/i, '') : a.resolution,
      aspect_ratio: a.aspect_ratio,
      quality: a.quality,
      mode: a.operation || a.mode,
      cinematic: a.cinematic,
      visual_dna_ids: a.visual_dna_ids,
      moodboard_ids: a.moodboard_ids,
      moodboard_id: a.moodboard_id,
      preset_id: a.preset_id
    }, a)
  };
}

function bootPre(toolName, args) {
  if (toolName) originTool = toolName;
  if (args) originArgs = args;
  if (state) return; // real data already arrived
  if (/^list_/.test(toolName || '')) {
    el('tool-title').textContent = toolName === 'list_sessions' ? 'Sessions' : 'List';
    setPhaseChip('Loading', true);
    el('stage').innerHTML = '';
    setPrompt('');
    return;
  }
  el('tool-title').textContent = TOOL_TITLES[toolName] || 'Generation';
  setCanvasRatio(args && (args.aspect_ratio || args.aspectRatio));
  if (args && (args.prompt || args.text || (Array.isArray(args.prompts) && args.prompts.length))) {
    var raw = args.prompt || args.text || (args.prompts.length + ' prompts — ' + args.prompts.join(' · '));
    setPrompt(promptHTML(raw), raw);
  }
  setPhaseChip('Preparing', true);
  renderChips(preRefSc(toolName, args || {}));
  if (!el('stage').innerHTML) {
    el('stage').innerHTML = '<div class="k-gen-grid n1"><div class="k-skel video"></div></div>';
  }
  window.kolbo.notifySize();
}

// The API's own names: video_from_image, voice_change, three_d.
function kindFromType(type) {
  type = String(type || '');
  if (/video|elements|first_last|lipsync/.test(type)) return 'video';
  if (/music|speech|sound|voice/.test(type)) return 'audio';
  return type === 'three_d' ? '3d' : /image/.test(type) ? 'image' : 'status';
}
function kindFromTool(tool, sc) {
  if (sc && sc.scenes) return 'scenes';
  if (/video|lipsync|elements|first_last/i.test(tool || '')) return 'video';
  if (/music|speech|sound/i.test(tool || '')) return 'audio';
  if (/3d/i.test(tool || '')) return '3d';
  var firstUrl = sc && Array.isArray(sc.urls) ? String(sc.urls[0] || '').split('?')[0].toLowerCase() : '';
  if (/\\.(mp4|mov|webm|mkv)$/.test(firstUrl)) return 'video';
  if (/\\.(mp3|wav|m4a|aac|ogg|flac)$/.test(firstUrl)) return 'audio';
  if (/\\.(glb|gltf|fbx|obj|usdz)$/.test(firstUrl)) return '3d';
  return 'image';
}

// Recover a successful legacy/text result when a host mounted the iframe from
// declaration metadata but the server did not recognize its Apps capability.
// Every generate_* tool on a text host answers a poll-window timeout with the
// same plain shape from pollOrTimedOut(): { state:'processing', generation_id,
// _timed_out }. No phase, no widget, no urls, so nothing above recognised it
// and the card stayed on its pre-render skeleton forever while the generation
// finished in the library. Rebuild the live card from the tool INPUT (same
// source completedFromPlain uses) and let it poll to completion.
function liveFromTimedOut(sc) {
  if (!sc || !sc.generation_id || isTerminal(sc.state) || Array.isArray(sc.urls)) return null;
  var ids = Array.isArray(sc.generation_ids) && sc.generation_ids.length > 1 ? sc.generation_ids : null;
  var live = Object.assign({}, preRefSc(originTool, originArgs), {
    widget: 'generation',
    phase: 'generating',
    tool: originTool,
    kind: kindFromTool(originTool, sc),
    prompt: originArgs.prompt || originArgs.text || '',
    model: sc.model || originArgs.model,
    settings: withSpeech({
      duration: originArgs.duration,
      is_draft: originArgs.draft,
      resolution: originArgs.draft === true ? '480p-draft' : originArgs.draft === false ? String(originArgs.resolution || '').replace(/-draft$/i, '') : originArgs.resolution,
      aspect_ratio: originArgs.aspect_ratio,
      quality: originArgs.quality,
      mode: originArgs.operation,
      visual_dna_ids: originArgs.visual_dna_ids,
      moodboard_id: originArgs.moodboard_id,
      preset_id: originArgs.preset_id
    }, originArgs),
    count: ids ? ids.length : (originArgs.num_images || 1),
    generation_id: sc.generation_id,
    poll_tool: 'get_generation_status',
    status_args: ids ? { generation_ids: ids, wait: true } : { generation_id: sc.generation_id, wait: true },
    session_id: sc.session_id || originArgs.session_id,
    project_id: sc.project_id || originArgs.project_id
  });
  if (ids) { live.generation_ids = ids; live.prompts = originArgs.prompts || []; }
  return live;
}

function completedFromPlain(sc) {
  if (!sc || (!Array.isArray(sc.urls) && !Array.isArray(sc.scenes))) return null;
  return Object.assign({}, preRefSc(originTool, originArgs), sc, {
    widget: 'generation',
    phase: 'completed',
    tool: originTool,
    kind: kindFromTool(originTool, sc),
    prompt: originArgs.prompt || originArgs.text || sc.prompt_used || '',
    model: sc.model || originArgs.model,
    settings: withSpeech({
      duration: sc.duration || originArgs.duration,
      is_draft: originArgs.draft,
      resolution: originArgs.draft === true ? '480p-draft' : originArgs.draft === false ? String(originArgs.resolution || '').replace(/-draft$/i, '') : originArgs.resolution,
      aspect_ratio: originArgs.aspect_ratio,
      quality: originArgs.quality,
      mode: originArgs.operation,
      preset_id: originArgs.preset_id
    }, originArgs),
    urls: sc.urls || [],
    session_id: sc.session_id || originArgs.session_id,
    project_id: sc.project_id || originArgs.project_id,
    open_url: sc.open_url
  });
}

/* ---------- wire host events ---------- */
// Paint before the host handshake: tool input may arrive late or be withheld.
bootPre(null, null);
window.kolbo.onToolResult(function (result) {
  var sc = result.structuredContent || structured(result);
  var list = listPayload(sc);
  if (list) return renderList(list);
  if (sc && (sc.phase || sc.widget)) return boot(sc);
  var recovered = completedFromPlain(sc) || liveFromTimedOut(sc);
  if (recovered) return boot(recovered);
  // Tool errored (or returned plain text): show it instead of a dead blank card.
  var txt = '';
  try { txt = (result.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join(' '); } catch (e) {}
  // An upload that ran out of time comes before the request, so nothing is running.
  if (/timed out|timeout|may have started/i.test(txt) && !/(upload|lookup) timed out/i.test(txt)) return renderUnconfirmed();
  if (result.isError || /error|failed/i.test(txt)) {
    renderError((txt || 'The request failed.').slice(0, 300));
  }
});
window.kolbo.onToolInput(function (args, info) { bootPre(info && info.name, args); });
window.kolbo.ready(function (ctx) {
  var info = ctx && ctx.toolInfo;
  if (!state && info) {
    originTool = (info.tool && info.tool.name) || originTool;
    var raw = info.result && (info.result.structuredContent || structured(info.result));
    var list = listPayload(raw);
    if (list) return renderList(list);
    if (raw) return boot(raw);
    bootPre(originTool, null);
  }
});
`;

function generationWidgetHtml() {
  return widgetPage({ title: 'Kolbo Generation', body: BODY, script: SCRIPT });
}

module.exports = { generationWidgetHtml };

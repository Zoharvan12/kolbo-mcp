'use strict';

const { BRIDGE_JS } = require('./bridge');
const { KOLBO_CSS, KOLBO_LOGO_SVG, KOLBO_LOGO_IMG } = require('./theme');

/**
 * Assemble a self-contained widget page. No build step — each widget module
 * provides a body skeleton + its script; we wrap with theme, bridge, and the
 * shared runtime helpers (theme sync, escaping, chips, formatting).
 */
function widgetPage({ title, body, script }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>${KOLBO_CSS}</style>
</head>
<body>
${body}
<script>${BRIDGE_JS}</script>
<script>
// ---- shared widget runtime ----
var KOLBO_LOGO_FALLBACK = ${JSON.stringify(KOLBO_LOGO_SVG)};
var KOLBO_LOGO = ${JSON.stringify(KOLBO_LOGO_IMG)};
// ---- shared inline SVG icon set (currentColor, 1em; replaces emoji so glyphs
// render identically in every host iframe instead of tofu boxes) ----
function _svg(inner, o) {
  o = o || {};
  var f = o.fill ? o.fill : 'none';
  var s = o.fill ? 'none' : 'currentColor';
  return '<svg class="k-ic" viewBox="0 0 24 24" width="1em" height="1em" fill="' + f + '" stroke="' + s +
    '" stroke-width="' + (o.w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
}
var ICONS = {
  mute: _svg('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M22 9l-6 6"/><path d="M16 9l6 6"/>'),
  info: _svg('<circle cx="12" cy="12" r="9"/><path d="M12 8h.01"/><path d="M11 12h1v5h1"/>'),
  upload: _svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>'),
  download: _svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>'),
  play: _svg('<path d="M8 5v14l11-7z"/>', { fill: 'currentColor', w: 1 }),
  pause: _svg('<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>', { fill: 'currentColor', w: 1 }),
  check: _svg('<path d="M20 6 9 17l-5-5"/>', { w: 2.4 }),
  x: _svg('<path d="M18 6 6 18M6 6l12 12"/>', { w: 2.4 }),
  warn: _svg('<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
  retry: _svg('<path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>'),
  edit: _svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  open: _svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/>'),
  arrowRight: _svg('<path d="M5 12h14"/><path d="M12 5l7 7-7 7"/>'),
  sparkle: _svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10z"/>', { fill: 'currentColor', w: 1 }),
  clock: _svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  sound: _svg('<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/>'),
  mic: _svg('<path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10a7 7 0 0 1-14 0"/><path d="M12 19v3"/>'),
  image: _svg('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>'),
  video: _svg('<path d="M23 7l-7 5 7 5z"/><rect x="1" y="5" width="15" height="14" rx="2"/>'),
  audio: _svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
  document: _svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h8"/>'),
  cube: _svg('<path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>'),
  file: _svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'),
  copy: _svg('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  chevronDown: _svg('<path d="M6 9l6 6 6-6"/>'),
  chevronLeft: _svg('<path d="M15 18l-6-6 6-6"/>'),
  chevronRight: _svg('<path d="M9 18l6-6-6-6"/>'),
  chevronUp: _svg('<path d="M18 15l-6-6-6 6"/>'),
  expand: _svg('<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>')
};
// Media-kind → icon (accepts model kind / media_type strings).
function kindIcon(kind) {
  switch (String(kind || '').toLowerCase()) {
    case 'image': return ICONS.image;
    case 'video': return ICONS.video;
    case 'audio': case 'music': case 'sound': case 'speech': return ICONS.audio;
    case 'document': case 'doc': return ICONS.document;
    case '3d': case 'three_d': case 'model': return ICONS.cube;
    default: return ICONS.file;
  }
}
// Text people wrote, one element per line, so each line reads in the direction of its own
// first letter. (One shared box with unicode-bidi: plaintext is not enough: Chrome then
// misplaces the brackets of an Arabic line that follows other lines.)
function linesHTML(s) {
  return String(s == null ? '' : s).split(/\\r?\\n/).map(function (l) { return '<div dir="auto">' + (esc(l) || '<br>') + '</div>'; }).join('');
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function el(id) { return document.getElementById(id); }
// Fill a box again. That removes the button that has the keyboard focus, and the next Tab would
// start at the top of the card, so the focus goes to the same button in the new drawing. An arrow
// at its end gives it to the other arrow. If the button is gone and instead is given, the element
// of that kind that now has its place gets it. Nothing is taken from the chat around the card.
function redraw(box, html, instead) {
  var was = document.activeElement;
  if (!was || !box.contains(was) || (document.hasFocus && !document.hasFocus())) was = null;
  var key = was && ['id', 'data-page', 'data-i', 'data-g', 'data-res', 'data-reply'].filter(function (k) { return was.getAttribute(k); })[0];
  var same = key && '[' + key + '=' + JSON.stringify(was.getAttribute(key)) + ']';
  var place = key ? Array.prototype.indexOf.call(box.querySelectorAll('[' + key + ']'), was) : -1;
  box.innerHTML = html;
  if (!key) return;
  var now = box.querySelector(same);
  if (!now && instead) { var all = box.querySelectorAll(instead); now = all[Math.min(place, all.length - 1)]; }
  if (!now) now = Array.prototype.slice.call(box.querySelectorAll('button, [tabindex="0"]')).pop(); // no pager any more: the last row
  if (now && now.disabled) now = box.querySelector(now.id === 'page-next' ? '#page-prev' : '#page-next');
  if (now && !now.disabled) now.focus({ preventScroll: true });
}
// Force-download via the api.kolbo.ai proxy (CDN files open inline otherwise —
// browsers display images/videos instead of saving them). The proxy serves Kolbo
// hosts only (kolbo-api mcpConnector/download.js, same list): any other file,
// like a stock photo, got an error page, so it opens at its own address.
var PROXY_HOSTS = /^https:\\/\\/((media|media-staging|media-dev|cdn)\\.kolbo\\.ai|kolboai-(production|development|staging)\\.ams3(\\.cdn)?\\.digitaloceanspaces\\.com|kolbo-general-media\\.fra1(\\.cdn)?\\.digitaloceanspaces\\.com)\\//i;
function downloadUrl(u) {
  if (!PROXY_HOSTS.test(u)) return u;
  return 'https://api.kolbo.ai/mcp/download?url=' + encodeURIComponent(u);
}
// Copy from a sandboxed widget iframe. Order: Clipboard API (Kolbo Code
// grants clipboard-write) → execCommand → host ui/copy-text (parent clipboard).
function writeClipboard(text) {
  text = String(text || '');
  function fallback() {
    if (!document.body) return false;
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }
  function host() {
    if (!window.kolbo || !window.kolbo.copyText) return Promise.resolve(false);
    return window.kolbo.copyText(text).then(function () { return true; }).catch(function () { return false; });
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
      return fallback() ? Promise.resolve(true) : host();
    });
  }
  if (fallback()) return Promise.resolve(true);
  return host();
}
// A picked item goes to the chat. Kobi Code pastes the id into the message box; most other hosts
// have no such call (they reject it, or never answer), so a click there did nothing at all.
// After that only an explicit Use button (send) may post a message, because it goes out at once;
// a plain click on a row or tile gets the same line to copy.
var chatBusy = false;
function toChat(anchor, id, title, send) {
  if (chatBusy) return;
  chatBusy = true;
  // Titles can come from other people: one short line of it, never a paragraph.
  function line(s) { s = String(s || '').replace(/\\s+/g, ' ').trim(); return s.length > 80 ? s.slice(0, 79) + '…' : s; }
  function answered(p) {
    return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no(new Error('no host reply')); }, 1500); })]);
  }
  function note(html) {
    var old = el('chat-note');
    if (old) old.parentNode.removeChild(old);
    if (html) {
      // The view may have been redrawn while the host was silent.
      var stage = el('stage');
      var n = document.createElement('div');
      n.id = 'chat-note';
      n.setAttribute('role', 'status');
      n.setAttribute('style', 'margin:8px 0;font-size:12px;color:var(--text-muted)');
      n.innerHTML = html;
      if (stage.contains(anchor)) anchor.parentNode.insertBefore(n, anchor.nextSibling);
      else stage.appendChild(n);
    }
    window.kolbo.notifySize();
  }
  var from = line(el('title').textContent);
  var text = 'Use ' + (title ? '"' + line(title) + '" ' : '') + '(id: ' + id + ')' + (from ? ' from ' + from : '') + '.';
  answered(window.kolbo.insertText(String(id))).then(function () { note(''); }, function () {
    return (send ? answered(window.kolbo.sendMessage(text)) : Promise.reject()).then(function () {
      note(ICONS.check + ' Sent to the chat.');
    }, function () {
      note((send ? 'If it did not appear in the chat, copy this line into your message:' : 'Copy this line into your message:') +
        '<textarea readonly rows="2" style="display:block;width:100%;margin:6px 0;padding:8px;resize:none;font:inherit;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:8px">' + esc(text) + '</textarea>' +
        '<button class="k-btn" id="chat-copy">' + ICONS.copy + ' Copy</button>');
      var box = el('chat-note').querySelector('textarea');
      box.focus(); // also brings it into view
      box.select();
      el('chat-copy').onclick = function () {
        writeClipboard(text).then(function (ok) { if (ok) el('chat-copy').innerHTML = ICONS.check + ' Copied'; });
      };
    });
  }).then(function () { chatBusy = false; });
}
function fmtCredits(n) { return (n == null) ? '' : (Math.round(n * 100) / 100) + ' cr'; }
function fmtDur(s) { if (s == null) return ''; s = Math.round(s); return s >= 60 ? Math.floor(s/60) + 'm ' + (s%60) + 's' : s + 's'; }
function applyTheme(ctx) {
  try {
    var theme = ctx && (ctx.theme || (ctx.styles && ctx.styles.theme));
    if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else if (theme === 'dark') document.documentElement.removeAttribute('data-theme');
  } catch (e) {}
}
window.kolbo.ready(function (ctx) { applyTheme(ctx); window.kolbo.notifySize(); });
// The header mark is a mark, not a link: "Open in Kolbo" is the one explicit way out.
window.kolbo.onThemeChange(applyTheme);

// Model chip: real icon when the API provided one, brand monogram fallback.
// The old icon host (kolbo-general-media.*.digitaloceanspaces.com) no longer resolves,
// and every card saved before the move still carries it, so those chips fell back
// to a letter. The same file lives on cdn.kolbo.ai.
function liveIconUrl(url) {
  var u = String(url || '');
  var at = u.indexOf('/models_icons/');
  var host = u.split('/')[2] || '';
  return /^https?:/i.test(u) && /digitaloceanspaces[.]com$/i.test(host) && at > 0
    ? 'https://cdn.kolbo.ai' + u.slice(at) : url;
}
function modelChipHTML(name, iconUrl) {
  if (!name) return '';
  iconUrl = liveIconUrl(iconUrl);
  var inner = iconUrl
    ? '<img src="' + esc(iconUrl) + '" data-mono="' + esc(name) + '" alt="">'
    : monogram(name);
  return '<span class="k-chip brand">' + inner + esc(name) + '</span>';
}
// Broken-image fallback. Names ride in a data attribute (esc() is attribute-safe) and
// this listener reads them as plain text; never splice a name into an inline JS handler,
// because the HTML parser decodes &#39; back to ' before the handler script runs.
document.addEventListener('error', function (e) {
  var t = e.target;
  if (t && t.tagName === 'IMG' && t.hasAttribute('data-mono')) t.outerHTML = monogram(t.getAttribute('data-mono'));
}, true);
function monogram(name) {
  var ch = String(name || '').replace(/^[@#]+/, '').trim().charAt(0) || '?';
  return '<span class="k-mono-icon">' + esc(ch.toUpperCase()) + '</span>';
}
// In-widget lightbox — every card (generation results, chips, media grid, list
// rows) opens media here. It shows inside the card at once, then asks the host
// for fullscreen: granted, it fills the host viewport; refused or unanswered,
// the in-card popup still works (a click never depends on the host answering).
// Any [data-peek] node opens it through ONE delegated listener, and the
// lightbox pages through the other [data-peek] items in the same #stage.
function ensurePeek() {
  if (el('peek')) return el('peek');
  var card = document.querySelector('.k-card') || document.body;
  var box = document.createElement('div');
  box.id = 'peek';
  box.className = 'k-peek';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Full view');
  box.hidden = true;
  box.innerHTML = '<div class="k-peek-bar"><span class="k-peek-cap" id="peek-cap" dir="auto"></span>'
    + '<span class="k-peek-count" id="peek-count"></span>'
    + '<button type="button" class="k-peek-btn" id="peek-dl" aria-label="Download"></button>'
    + '<button type="button" class="k-peek-btn" id="peek-close" aria-label="Close"></button></div>'
    + '<div class="k-peek-stage" id="peek-stage"><img id="peek-img" alt="">'
    // nofullscreen: host iframes are never granted allow="fullscreen", so the
    // native button is always greyed out. The lightbox IS the fullscreen view.
    + '<video id="peek-video" playsinline controls controlslist="nofullscreen"></video></div>'
    + '<div class="k-peek-strip" id="peek-strip" hidden></div>'
    + '<button type="button" class="k-peek-nav prev" id="peek-prev" aria-label="Previous"></button>'
    + '<button type="button" class="k-peek-nav next" id="peek-next" aria-label="Next"></button>';
  card.appendChild(box);
  el('peek-close').innerHTML = ICONS.x;
  el('peek-dl').innerHTML = ICONS.download;
  el('peek-prev').innerHTML = ICONS.chevronLeft;
  el('peek-next').innerHTML = ICONS.chevronRight;
  el('peek-close').onclick = function (e) { e.stopPropagation(); closePeek(); };
  el('peek-prev').onclick = function (e) { e.stopPropagation(); stepPeek(-1); };
  el('peek-next').onclick = function (e) { e.stopPropagation(); stepPeek(1); };
  el('peek-dl').onclick = function (e) {
    e.stopPropagation();
    var it = peekList[peekIndex];
    if (it) window.kolbo.openLink(downloadUrl(it.dl || it.url));
  };
  box.onclick = function (e) { if (e.target === box || e.target === el('peek-stage')) closePeek(); };
  // Touch hosts have no arrow keys: a horizontal swipe pages.
  var x0 = null;
  box.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', function (e) {
    if (x0 == null) return;
    var dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) stepPeek(dx < 0 ? 1 : -1);
  }, { passive: true });
  return box;
}
function peekAttrs(url, kind, cap) {
  if (!url) return '';
  return ' role="button" tabindex="0" aria-label="' + esc(cap ? 'View ' + cap : 'View') + '" data-peek="' + esc(url) + '" data-peek-kind="' + esc(kind || 'image') + '" data-peek-cap="' + esc(cap || '') + '"';
}
function peekItem(node) {
  return {
    url: node.getAttribute('data-peek'),
    kind: node.getAttribute('data-peek-kind') || 'image',
    cap: node.getAttribute('data-peek-cap') || '',
    dl: node.getAttribute('data-peek-dl') || '',
    thumb: node.tagName === 'IMG' ? node.getAttribute('src') : '' // small, and already loaded
  };
}
document.addEventListener('click', function (e) {
  var node = e.target && e.target.closest && e.target.closest('[data-peek]');
  if (!node || node.closest('#peek')) return;
  // A control INSIDE a previewable tile (download, use, a player) keeps its own job.
  var ctl = e.target.closest('button, a, audio, video[controls]');
  if (ctl && ctl !== node && node.contains(ctl)) return;
  e.preventDefault();
  e.stopPropagation();
  var scope = node.closest('#stage') || node.parentNode;
  var seen = {};
  var list = [];
  Array.prototype.forEach.call(scope.querySelectorAll('[data-peek]'), function (n) {
    var it = peekItem(n);
    if (!it.url || seen[it.url]) return;
    seen[it.url] = 1;
    list.push(it);
  });
  var at = peekItem(node);
  openPeek(at.url, at.kind, at.cap, {
    list: list,
    time: +node.getAttribute('data-peek-time') || 0,
    inline: node.getAttribute('data-peek-inline') === 'true'
  });
}, true);
var peekList = [];
var peekIndex = 0;
// Whether THIS peek took the iframe fullscreen — only then does closing it
// hand the display mode back.
var peekWentFullscreen = false;
var peekFrom = null; // what had the focus before, to give it back
function showPeekItem(time) {
  var it = peekList[peekIndex];
  var img = el('peek-img');
  var vid = el('peek-video');
  var oldNote = el('peek-stage') && el('peek-stage').querySelector('.k-vnote');
  if (oldNote) oldNote.parentNode.removeChild(oldNote);
  vid.removeAttribute('data-unplayable');
  if (it.kind === 'video') {
    img.removeAttribute('src');
    vid.setAttribute('src', it.url);
    vid.setAttribute('data-master', it.dl || it.url);
    guardPlayback(vid);
    if (time) vid.addEventListener('loadedmetadata', function () { try { vid.currentTime = time; } catch (e) {} }, { once: true });
    var p = vid.play && vid.play();
    if (p && p.catch) p.catch(function () {});
  } else {
    try { vid.pause(); } catch (e) {}
    vid.removeAttribute('src');
    img.setAttribute('src', it.url);
  }
  el('peek-cap').textContent = it.cap || '';
  var many = peekList.length > 1;
  el('peek-count').textContent = many ? (peekIndex + 1) + ' / ' + peekList.length : '';
  el('peek-prev').hidden = !many;
  el('peek-next').hidden = !many;
  var strip = el('peek-strip');
  strip.hidden = !many;
  Array.prototype.forEach.call(strip.children, function (t, i) {
    t.classList.toggle('on', i === peekIndex);
    if (i === peekIndex && t.scrollIntoView) { try { t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {} }
  });
}
// Filmstrip under the lightbox: every item in the set, current one outlined.
function buildPeekStrip() {
  var strip = el('peek-strip');
  strip.innerHTML = peekList.length > 1 ? peekList.map(function (it, i) {
    var inner = it.thumb ? '<img src="' + esc(it.thumb) + '" alt="" loading="lazy">' : it.kind === 'video'
      ? '<video src="' + esc(it.url) + '#t=0.1" muted playsinline preload="metadata"></video>'
      : it.kind === 'image' ? '<img src="' + esc(it.url) + '" alt="" loading="lazy">' : kindIcon(it.kind);
    return '<button type="button" class="k-peek-thumb" data-strip="' + i + '" aria-label="Item ' + (i + 1) + '">' + inner + '</button>';
  }).join('') : '';
  Array.prototype.forEach.call(strip.children, function (t) {
    t.onclick = function (e) { e.stopPropagation(); peekIndex = +t.getAttribute('data-strip'); showPeekItem(0); };
  });
}
function stepPeek(d) {
  var box = el('peek');
  if (!box || box.hidden || peekList.length < 2) return;
  peekIndex = (peekIndex + d + peekList.length) % peekList.length;
  showPeekItem(0);
}
function openPeek(url, kind, cap, opts) {
  if (!url) return;
  opts = opts || {};
  var box = ensurePeek();
  peekList = [{ url: url, kind: kind || 'image', cap: cap || '' }];
  peekIndex = 0;
  (opts.list || []).forEach(function (it, i) { if (it.url === url) { peekList = opts.list; peekIndex = i; } });
  // Pause inline players so two soundtracks never overlap.
  Array.prototype.forEach.call(document.querySelectorAll('video'), function (v) {
    if (v.id !== 'peek-video') { try { v.pause(); } catch (e) {} }
  });
  buildPeekStrip();
  showPeekItem(opts.time || 0);
  if (box.hidden) peekFrom = document.activeElement;
  box.hidden = false;
  document.documentElement.classList.add('k-peek-open');
  el('peek-close').focus({ preventScroll: true });
  if (window.kolbo && window.kolbo.notifySize) window.kolbo.notifySize();
  // Reference previews stay in the chat card instead of handing placement to
  // the host's fullscreen surface. Result previews keep their existing expand.
  if (opts.inline || peekWentFullscreen || !window.kolbo || !window.kolbo.requestDisplayMode) return;
  try {
    window.kolbo.requestDisplayMode('fullscreen').then(function (res) {
      if (!(res && res.mode === 'fullscreen')) return;
      // Closed before the host answered — hand the grant straight back.
      if (box.hidden) { window.kolbo.requestDisplayMode('inline').catch(function () {}); return; }
      peekWentFullscreen = true;
      document.documentElement.classList.add('k-peek-fs');
      if (window.kolbo.setFullscreen) window.kolbo.setFullscreen(true);
    }).catch(function () {});
  } catch (e) {}
}
function closePeek(hostExited) {
  var box = el('peek');
  if (!box || box.hidden) return;
  box.hidden = true;
  document.documentElement.classList.remove('k-peek-open');
  el('peek-img').removeAttribute('src');
  el('peek-strip').innerHTML = '';
  var vid = el('peek-video');
  if (vid) { try { vid.pause(); } catch (e) {} vid.removeAttribute('src'); }
  if (peekWentFullscreen) {
    peekWentFullscreen = false;
    document.documentElement.classList.remove('k-peek-fs');
    if (hostExited !== true) { try { window.kolbo.requestDisplayMode('inline').catch(function () {}); } catch (e) {} }
    if (window.kolbo.setFullscreen) window.kolbo.setFullscreen(false);
  }
  if (peekFrom && peekFrom.focus) peekFrom.focus({ preventScroll: true });
  peekFrom = null;
  if (window.kolbo && window.kolbo.notifySize) window.kolbo.notifySize();
}
// The host's own exit control (claude.ai's fullscreen X / Esc) drops the card
// back to inline without asking us — close the lightbox along with it.
window.kolbo.onThemeChange(function (ctx) {
  if (peekWentFullscreen && ctx && ctx.displayMode && ctx.displayMode !== 'fullscreen') closePeek(true);
});
function onCardKey(e) {
  if (e.key === 'Escape') closePeek();
  else if (e.key === 'ArrowLeft') stepPeek(-1);
  else if (e.key === 'ArrowRight') stepPeek(1);
  // Rows and pictures with role="button" answer Enter and Space like a real button. Only the
  // focused one: a real button inside a row is pressed by the browser itself.
  else if ((e.key === 'Enter' || e.key === ' ') && !e.defaultPrevented) {
    var t = e.target;
    if (!t || !t.getAttribute || t.getAttribute('role') !== 'button' || t.tagName === 'BUTTON') return;
    e.preventDefault();
    if (!e.repeat) t.click();
  }
}
document.addEventListener('keydown', onCardKey);
// Every inline <video controls> gets an Expand button (and double-click) that
// opens the lightbox at the current time; the native fullscreen button is
// hidden because the host iframe can never honour it. A MutationObserver
// covers every render path (results, batch/status grids, scenes, media-grid
// play swap) with no per-widget wiring.
function wireVideoExpand(root) {
  if (!root || !root.querySelectorAll) return;
  var vids = root.tagName === 'VIDEO' ? [root] : root.querySelectorAll('video[controls]');
  Array.prototype.forEach.call(vids, function (v) {
    if (v.id === 'peek-video' || !v.controls || v.getAttribute('data-expand') || !v.parentNode) return;
    var src = v.getAttribute('src');
    if (!src) return;
    v.setAttribute('data-expand', '1');
    // One player skin everywhere: native controls cannot be styled and their
    // fullscreen button never works in a host iframe. Ours is a centre play
    // button plus a bottom bar (track, playhead, time, mute, expand).
    v.controls = false;
    v.removeAttribute('controls');
    var host = v.parentNode;
    try { if (getComputedStyle(host).position === 'static') host.style.position = 'relative'; } catch (e) {}
    var ui = document.createElement('div');
    ui.className = 'k-vui';
    ui.innerHTML = '<button type="button" class="k-vplay" aria-label="Play"></button>'
      + '<div class="k-vbar"><div class="k-vtrack"><i class="k-vfill"></i><i class="k-vhead"></i></div>'
      + '<span class="k-vtime">0:00</span>'
      + '<button type="button" class="k-vmute" aria-label="Mute"></button>'
      + '<button type="button" class="k-vexp" aria-label="Expand video"></button></div>';
    var q = function (c) { return ui.querySelector(c); };
    var play = q('.k-vplay'), track = q('.k-vtrack'), fill = q('.k-vfill'), head = q('.k-vhead');
    var time = q('.k-vtime'), mute = q('.k-vmute'), exp = q('.k-vexp');
    mute.innerHTML = ICONS.sound;
    exp.innerHTML = ICONS.expand;
    exp.setAttribute('data-peek', src);
    exp.setAttribute('data-peek-kind', 'video');
    var holder = host.closest && host.closest('[title]');
    if (holder) exp.setAttribute('data-peek-cap', holder.getAttribute('title'));
    function clock(t) { t = isFinite(t) ? Math.max(0, Math.floor(t)) : 0; return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }
    function paint() {
      var d = v.duration, p = d > 0 ? Math.min(1, v.currentTime / d) : 0;
      fill.style.width = (p * 100) + '%';
      head.style.left = (p * 100) + '%';
      time.textContent = clock(v.currentTime) + (d > 0 ? ' / ' + clock(d) : '');
    }
    function state() {
      var on = !v.paused && !v.ended;
      ui.classList.toggle('playing', on);
      play.innerHTML = on ? ICONS.pause : ICONS.play;
      play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    }
    function toggle() { if (v.paused) { var r = v.play(); if (r && r.catch) r.catch(function () {}); } else v.pause(); }
    play.onclick = function (e) { e.stopPropagation(); toggle(); };
    v.addEventListener('click', toggle);
    v.addEventListener('play', state); v.addEventListener('pause', state); v.addEventListener('ended', state);
    v.addEventListener('timeupdate', paint); v.addEventListener('loadedmetadata', paint);
    mute.onclick = function (e) { e.stopPropagation(); v.muted = !v.muted; mute.innerHTML = v.muted ? ICONS.mute : ICONS.sound; };
    function mark() { exp.setAttribute('data-peek-time', String(v.currentTime || 0)); }
    exp.addEventListener('pointerdown', mark);
    exp.addEventListener('keydown', mark);
    v.addEventListener('dblclick', function (e) { e.preventDefault(); mark(); exp.click(); });
    function seekTo(e) {
      var r = track.getBoundingClientRect();
      var p = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
      if (v.duration > 0) { v.currentTime = p * v.duration; paint(); }
    }
    track.onpointerdown = function (e) {
      e.preventDefault(); e.stopPropagation();
      try { track.setPointerCapture(e.pointerId); } catch (x) {}
      seekTo(e);
      track.onpointermove = seekTo;
      track.onpointerup = track.onpointercancel = function () { track.onpointermove = null; };
    };
    host.insertBefore(ui, v.nextSibling);
    paint(); state();
    guardPlayback(v);
  });
}
// Some outputs cannot be decoded by a browser: 10/12-bit HEVC (Bytedance
// Upscaler Pro, Seedance 1080p masters) either errors or plays sound over a
// black frame. An error can also mean the file is gone: the browser reports both
// the same way. Replace the dead player with a clear note and
// a Download button instead of leaving the user staring at nothing.
function guardPlayback(v) {
  if (!v || v.getAttribute('data-guard')) return;
  v.setAttribute('data-guard', '1');
  function fail(blackPicture) {
    if (v.getAttribute('data-unplayable') || !v.parentNode) return;
    v.setAttribute('data-unplayable', '1');
    try { v.pause(); } catch (e) {}
    var url = v.getAttribute('data-master') || v.currentSrc || v.getAttribute('src'); // the original, not the preview copy
    var note = document.createElement('div');
    note.className = 'k-vnote';
    note.innerHTML = '<div class="k-vnote-t"></div><div class="k-vnote-s"></div><button type="button" class="k-btn primary"></button>';
    note.querySelector('.k-vnote-t').textContent = blackPicture ? "This video can't play in the browser" : 'This video could not be played here';
    note.querySelector('.k-vnote-s').textContent = blackPicture
      ? 'It uses a high-quality format (HEVC, 10/12-bit) most browsers do not decode. Download it and open it in a video player.'
      : 'The browser may not support its format, or the file is no longer available.';
    var dl = note.querySelector('button');
    dl.innerHTML = ICONS.download + ' Download video';
    dl.onclick = function (e) { e.stopPropagation(); window.kolbo.openLink(downloadUrl(url)); };
    v.parentNode.insertBefore(note, v.nextSibling);
    if (window.kolbo && window.kolbo.notifySize) window.kolbo.notifySize();
  }
  v.addEventListener('error', function () {
    var code = v.error && v.error.code;
    // 3 = decode failure, 4 = format not supported. Network errors (2) are not a format problem.
    if (code === 3 || code === 4) fail();
  });
  // Sound with no picture: time advances but no video frame was ever decoded.
  v.addEventListener('timeupdate', function () {
    if (v.currentTime < 1.2 || v.getAttribute('data-unplayable')) return;
    var q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
    if ((q && q.totalVideoFrames === 0) || (v.readyState >= 2 && v.videoWidth === 0)) fail(true);
  });
}
// Every inline <audio controls> becomes: play button + waveform + time. The
// bars come from the real audio when the host lets us decode it (fetch +
// AudioContext, first play only, size-capped); until then they are a stable
// shape derived from the url, so a row never changes height or jumps.
function waveSeed(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function fakePeaks(src, n) {
  var seed = waveSeed(src), out = [];
  for (var i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    var r = (seed >>> 8) / 16777216;
    var env = 0.45 + 0.55 * Math.sin(Math.PI * (i + 1) / (n + 1));
    out.push(Math.max(0.12, Math.min(1, (0.25 + r * 0.75) * env + 0.1)));
  }
  return out;
}
function realPeaks(src, n) {
  return fetch(src, { mode: 'cors' }).then(function (r) {
    var len = +r.headers.get('content-length') || 0;
    if (len > 12000000) throw new Error('too big');
    return r.arrayBuffer();
  }).then(function (buf) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    return new Promise(function (ok, no) { new Ctx().decodeAudioData(buf, ok, no); });
  }).then(function (audio) {
    var ch = audio.getChannelData(0), step = Math.max(1, Math.floor(ch.length / n)), out = [], max = 0.0001;
    for (var i = 0; i < n; i++) {
      var sum = 0, from = i * step, to = Math.min(ch.length, from + step), c = 0;
      for (var j = from; j < to; j += Math.max(1, Math.floor(step / 64))) { sum += Math.abs(ch[j]); c++; }
      var v = c ? sum / c : 0; out.push(v); if (v > max) max = v;
    }
    return out.map(function (v) { return Math.max(0.12, v / max); });
  });
}
function wireAudioSkin(root) {
  if (!root || !root.querySelectorAll) return;
  var list = root.tagName === 'AUDIO' ? [root] : root.querySelectorAll('audio[controls]');
  Array.prototype.forEach.call(list, function (a) {
    if (a.getAttribute('data-wave') || !a.parentNode) return;
    var src = a.getAttribute('src');
    if (!src) return;
    a.setAttribute('data-wave', '1');
    a.controls = false; a.removeAttribute('controls'); a.style.display = 'none';
    var N = 56;
    var ui = document.createElement('div');
    ui.className = 'k-wave';
    ui.innerHTML = '<button type="button" class="k-wave-play" aria-label="Play"></button>'
      + '<div class="k-wave-bars" role="slider" tabindex="0" aria-label="Seek"></div>'
      + '<span class="k-wave-time">0:00</span>';
    var btn = ui.querySelector('.k-wave-play'), bars = ui.querySelector('.k-wave-bars'), time = ui.querySelector('.k-wave-time');
    function draw(peaks) {
      bars.innerHTML = peaks.map(function (p) { return '<i style="height:' + Math.round(p * 100) + '%"></i>'; }).join('');
      paint();
    }
    function clock(t) { t = isFinite(t) ? Math.max(0, Math.floor(t)) : 0; return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }
    function paint() {
      var d = a.duration, p = d > 0 ? a.currentTime / d : 0;
      var upto = Math.round(p * bars.children.length);
      Array.prototype.forEach.call(bars.children, function (b, i) { b.classList.toggle('on', i < upto); });
      time.textContent = clock(a.currentTime) + (d > 0 ? ' / ' + clock(d) : '');
    }
    function state() { btn.innerHTML = a.paused ? ICONS.play : ICONS.pause; btn.setAttribute('aria-label', a.paused ? 'Play' : 'Pause'); }
    var decoded = false;
    function toggle() {
      if (a.paused) {
        if (a.error) { a.load(); paint(); } // a failed file is not fetched again by play()
        var r = a.play(); if (r && r.catch) r.catch(function () {});
        if (!decoded) { decoded = true; try { realPeaks(src, N).then(draw).catch(function () {}); } catch (e) {} }
      } else a.pause();
    }
    btn.onclick = function (e) { e.stopPropagation(); toggle(); };
    a.addEventListener('play', state); a.addEventListener('pause', state); a.addEventListener('ended', state);
    a.addEventListener('timeupdate', paint); a.addEventListener('loadedmetadata', paint);
    a.addEventListener('error', function () { state(); time.textContent = 'Could not load this audio'; });
    function seekTo(e) {
      var r = bars.getBoundingClientRect(), p = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
      if (a.duration > 0) { a.currentTime = p * a.duration; paint(); }
    }
    bars.onpointerdown = function (e) {
      e.preventDefault(); e.stopPropagation();
      try { bars.setPointerCapture(e.pointerId); } catch (x) {}
      seekTo(e); bars.onpointermove = seekTo;
      bars.onpointerup = bars.onpointercancel = function () { bars.onpointermove = null; };
    };
    bars.onkeydown = function (e) {
      if (e.key === 'ArrowRight') { a.currentTime = Math.min(a.duration || 0, a.currentTime + 5); paint(); }
      else if (e.key === 'ArrowLeft') { a.currentTime = Math.max(0, a.currentTime - 5); paint(); }
      else if (e.key === ' ') { e.preventDefault(); toggle(); }
    };
    a.parentNode.insertBefore(ui, a);
    draw(fakePeaks(src, N)); state();
  });
}
if (window.MutationObserver) {
  new MutationObserver(function (muts) {
    muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { wireVideoExpand(n); wireAudioSkin(n); }); });
  }).observe(document.documentElement, { childList: true, subtree: true });
}
// Pull structuredContent out of a tools/call result (host bridge shape).
function structured(res) {
  if (!res) return null;
  if (res.structuredContent) return res.structuredContent;
  if (res.result) return structured(res.result);
  try {
    var t = (res.content || []).filter(function (c) { return c.type === 'text'; })[0];
    return t ? JSON.parse(t.text) : null;
  } catch (e) { return null; }
}
// What a result without card data says (an error, "No projects found."), cut to a short note.
function resultText(res) {
  var t = ((res && res.content) || []).filter(function (c) { return c.type === 'text'; })[0];
  t = String((t && t.text) || '').replace(/\\s*\\[[A-Z]+(_[A-Z]+)+\\]/g, '').trim(); // no [ERROR_CODES] on a card
  return t.length > 300 ? t.slice(0, 299) + '…' : t;
}
// A result a grid or the catalog cannot draw. A failed call says why; anything else (a payload of
// an old host, no match) folds the card away instead of leaving it on Loading.
function noCardData(result) {
  if (result.isError) {
    el('stage').classList.remove('k-empty');
    el('stage').innerHTML = '<div class="k-error">' + ICONS.warn + ' <span>' + esc(resultText(result) || 'Something went wrong. Please ask again.') + '</span></div>';
  } else document.querySelector('.k-card').style.display = 'none';
  window.kolbo.notifySize();
}
// Hosts that do not advertise MCP Apps (Kolbo Code) get plain JSON
// ({ sessions }, { generations }, { projects }, …) with no items[].
// Normalize those shapes so list.html and the generation fallback can
// leave Loading on first paint without waiting for a newer host.
function listPayload(sc) {
  if (!sc || typeof sc !== 'object') return null;
  if (sc.widget && sc.widget !== 'list') return null;
  if (sc.phase || sc.generation_id || sc.generation_ids) return null;
  if (Array.isArray(sc.items)) {
    return {
      widget: 'list',
      title: sc.title || 'List',
      items: sc.items,
      total: sc.total !== undefined ? sc.total : sc.items.length // null: the server does not know it
    };
  }
  var key = sc.sessions ? 'sessions' : sc.projects ? 'projects' : sc.generations ? 'generations'
    : sc.agents ? 'agents' : sc.docs ? 'docs' : sc.folders ? 'folders' : sc.sources ? 'sources' : '';
  var rows = key ? sc[key] : null;
  if (!Array.isArray(rows)) return null;
  var titles = {
    sessions: 'Sessions', projects: 'Projects', generations: 'Generations',
    agents: 'Agents', docs: 'Docs', folders: 'Folders', sources: 'Knowledge Base'
  };
  return {
    widget: 'list',
    title: sc.title || titles[key] || 'List',
    items: rows.map(function (row) {
      var types = Array.isArray(row.types)
        ? row.types.filter(function (x) { return typeof x === 'string'; })
        : String(row.type || '').split('|').filter(Boolean);
      var id = row.session_id || row.id || row.generation_id || row.file_key;
      var name = row.name || row.title || (row.prompt ? String(row.prompt).slice(0, 80) : '') || types[0] || 'Item';
      return {
        id: id,
        title: name,
        subtitle: [
          types.join(', ') || row.role || row.status || row.description,
          row.updated_at ? String(row.updated_at).slice(0, 10) : null,
          row.output_count ? row.output_count + ' outputs' : null
        ].filter(Boolean).join(' · '),
        badge: types[0] || row.role || row.status,
        open_url: row.open_url || row.share_url || null,
        meta: row.item_count != null ? String(row.item_count) : undefined
      };
    }),
    total: sc.total !== undefined ? sc.total : (sc.count != null ? sc.count : rows.length)
  };
}
</script>
<script>${script}</script>
</body>
</html>`;
}

module.exports = { widgetPage };

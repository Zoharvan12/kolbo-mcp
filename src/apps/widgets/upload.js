'use strict';

const { widgetPage } = require('../html');

/**
 * Upload widget — media_upload_widget tool.
 *
 * Lets claude.ai users upload LOCAL files (images / video / audio / documents)
 * into their Kolbo media library from inside the chat. Chat attachments are
 * unreachable from remote MCP servers — this widget is the bridge: the file is
 * POSTed straight from the iframe to api.kolbo.ai/mcp/upload with a
 * short-lived, upload-only ticket (never the user's API key).
 *
 * Mobile (Claude iOS/Android): WebKit drops <input type=file> selections inside
 * cross-origin MCP App iframes, so the primary CTA openLinks a TOP-LEVEL
 * upload page (/mcp/upload-ui) where the native picker works. Desktop keeps
 * the in-chat picker; empty-selection after pick also offers the external page.
 *
 * structuredContent: {
 *   widget: 'upload', title, upload_url, upload_ui_url, token, expires_at (epoch ms),
 *   accept (input accept attr), max_files, max_mb: {image,video,audio,document},
 *   project_id?
 * }
 *
 * Flow (desktop): pick/drop files -> client-side type+size validation -> XHR
 * upload (2 concurrent, per-file progress + thumbnails) -> per-file CDN URL.
 * Every completed file is pushed into the model context silently; the
 * "Use these files" button sends one chat message with all URLs.
 */

const BODY = `
<style>
/* The real control is the invisible file input: its focus shows on the drop box. */
#picker:focus-visible + #drop { outline: 2px solid var(--brand); outline-offset: 2px; }
</style>
<div class="k-card">
  <div class="k-head">
    <span class="k-logo" id="logo"></span>
    <span class="k-title" id="title">Upload media</span>
    <span class="k-spacer"></span>
    <span class="k-chip" id="count-chip" style="display:none"></span>
  </div>
  <div class="k-body">
    <input type="file" id="picker" multiple accept="*/*" aria-label="Choose files to upload" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0,0,0,0)">
    <div id="drop" style="border:1.5px dashed var(--border);border-radius:12px;padding:22px 14px;text-align:center;cursor:pointer;transition:border-color .15s,background .15s;-webkit-tap-highlight-color:transparent">
      <div id="drop-icon" style="font-size:26px;line-height:1;margin-bottom:8px;color:var(--text-muted)"></div>
      <div id="drop-title" style="font-size:13px;font-weight:600">Click or drop files here</div>
      <div id="accept-hint" style="font-size:11.5px;color:var(--text-muted);margin-top:4px;line-height:1.35"></div>
    </div>
    <div id="rows" style="margin-top:10px"></div>
    <div class="k-actions" id="actions" style="display:none"></div>
    <div id="notice" style="display:none;margin-top:8px;font-size:12px;color:var(--text-muted);line-height:1.4"></div>
  </div>
  <div class="k-footer">
    <span><a href="#" id="kolbo-link">Kolbo.AI</a> Media Library</span>
  </div>
</div>
`;

const SCRIPT = `
el('logo').innerHTML = KOLBO_LOGO + '<span>Kolbo</span>';
el('drop-icon').innerHTML = ICONS.upload;
el('kolbo-link').onclick = function (e) { e.preventDefault(); window.kolbo.openLink('https://app.kolbo.ai/media-library'); };

var state = null;
var items = []; // {file, kind, status, pct, url, err, id, thumb, handed: given to the chat by "Use", fatal: no retry, sent: every byte left, server is saving it}
var nextItemId = 1;
var CONCURRENCY = 2;
var active = 0;
var handoverNote = ''; // what the last "Use" click ended with
var pickerArmed = false;

var KINDS = {
  image: { exts: ['jpg','jpeg','png','webp','gif','heic','heif','avif','bmp','tif','tiff'], icon: ICONS.image },
  video: { exts: ['mp4','mov','webm','m4v','mkv','avi'], icon: ICONS.video },
  audio: { exts: ['mp3','wav','m4a','aac','ogg','flac'], icon: ICONS.audio },
  document: { exts: ['pdf','txt','md','csv','json','docx','xlsx','pptx','doc','xls'], icon: ICONS.document }
};

function isMobileHost() {
  var ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  // iPadOS desktop-UA spoof
  if (navigator.maxTouchPoints > 1 && /MacIntel/.test(navigator.platform || '')) return true;
  return false;
}

function classify(file) {
  var name = (file && file.name) || '';
  var ext = name.indexOf('.') >= 0 ? String(name).split('.').pop().toLowerCase() : '';
  if (ext) {
    for (var k in KINDS) { if (KINDS[k].exts.indexOf(ext) !== -1) return k; }
  }
  // Mobile Photos often yields a MIME with a weak/missing filename.
  var mime = String((file && file.type) || '').toLowerCase();
  if (mime.indexOf('image/') === 0) return 'image';
  if (mime.indexOf('video/') === 0) return 'video';
  if (mime.indexOf('audio/') === 0) return 'audio';
  if (mime === 'application/pdf' || mime.indexOf('text/') === 0 || mime.indexOf('application/vnd.') === 0 || mime === 'application/msword' || mime === 'application/json') return 'document';
  return null;
}

function filenameFor(it) {
  var n = (it.file && it.file.name) || '';
  if (n && n.indexOf('.') !== -1) return n;
  var ext = { image: 'jpg', video: 'mp4', audio: 'mp3', document: 'pdf' }[it.kind] || 'bin';
  return 'upload-' + it.id + '.' + ext;
}

function fileLine(it, idx) { return (idx + 1) + '. ' + filenameFor(it) + ' (' + it.kind + '): ' + it.url; }

function fmtSize(b) {
  if (b == null) return '';
  if (b > 1024 * 1024) return (Math.round(b / 1024 / 102.4) / 10) + 'MB';
  return Math.max(1, Math.round(b / 1024)) + 'KB';
}

function expired() { return state && state.expires_at && Date.now() > state.expires_at; }

function uploadUiUrl() {
  if (!state) return '';
  var base = state.upload_ui_url || String(state.upload_url || '').replace(/\\/upload\\/?$/, '/upload-ui');
  if (!base) return '';
  var cfg = {
    token: state.token,
    upload_url: state.upload_url,
    title: state.title || 'Upload media',
    kinds: state.kinds,
    max_files: state.max_files,
    max_mb: state.max_mb,
    project_id: state.project_id,
    expires_at: state.expires_at
  };
  try {
    var json = JSON.stringify(cfg);
    var b64 = btoa(unescape(encodeURIComponent(json))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    return base + '#' + b64;
  } catch (e) {
    return base + '#' + encodeURIComponent(JSON.stringify(cfg));
  }
}

function openExternalUploader() {
  if (expired()) return showExpired();
  var url = uploadUiUrl();
  if (!url) return;
  window.kolbo.openLink(url);
  el('notice').style.display = '';
  el('notice').innerHTML = ICONS.open + ' Uploader opened. After files finish, return here and paste the copied message into the chat.';
  window.kolbo.notifySize();
}

// The one status line under the file list. An empty text hides it.
function showNotice(html) {
  el('notice').style.display = html ? '' : 'none';
  el('notice').innerHTML = html;
}

function boot(sc) {
  if (!sc || sc.widget !== 'upload') return;
  state = sc;
  if (sc.title) el('title').textContent = sc.title;
  var kinds = sc.kinds && sc.kinds.length ? sc.kinds : ['image','video','audio','document'];
  var exts = [];
  kinds.forEach(function (k) { if (KINDS[k]) exts = exts.concat(KINDS[k].exts); });
  el('picker').setAttribute('accept', exts.map(function (e) { return '.' + e; }).concat(kinds.map(function (k) { return k + '/*'; })).join(','));
  var maxN = sc.max_files || 20;
  var mobile = isMobileHost();
  if (mobile) {
    el('drop-title').textContent = 'Tap to open uploader';
    el('accept-hint').textContent = kinds.join(' · ') + (maxN === 1 ? ' — one file' : ' — up to ' + maxN + ' files') + '. Opens a full-screen picker (required on iPhone & Android).';
  } else {
    el('drop-title').textContent = 'Click or drop files here';
    el('accept-hint').textContent = kinds.join(' · ') + (maxN === 1 ? ' — one file' : ' — up to ' + maxN + ' files');
  }
  if (expired()) return showExpired();
  startActions();
}

function startActions() {
  var mobile = isMobileHost();
  // Always offer the external path — desktop users may be inside a host that
  // also sandboxes file inputs; mobile uses it as the primary CTA.
  el('actions').style.display = '';
  el('actions').innerHTML = mobile
    ? '<button class="k-btn primary" id="btn-external" style="width:100%;min-height:44px">' + ICONS.upload + ' Open uploader</button>' +
      '<button class="k-btn ghost" id="btn-inline">Try in-chat picker</button>'
    : '<button class="k-btn ghost" id="btn-external">' + ICONS.open + ' Open full-screen uploader</button>';
  el('btn-external').onclick = function (e) { e.preventDefault(); e.stopPropagation(); openExternalUploader(); };
  var inline = el('btn-inline');
  if (inline) inline.onclick = function (e) { e.preventDefault(); e.stopPropagation(); armInlinePicker(); };
  window.kolbo.notifySize();
}

function showExpired() {
  el('drop').style.pointerEvents = 'none';
  el('drop').style.opacity = '0.5';
  // The ways to add a file go. "Use" for the finished ones stays.
  ['btn-external', 'btn-inline', 'btn-more'].forEach(function (id) { if (el(id)) el(id).style.display = 'none'; });
  el('notice').style.display = '';
  el('notice').innerHTML = ICONS.clock + ' This upload window expired. Ask the assistant for a new upload card.';
  window.kolbo.notifySize();
}

function armInlinePicker() {
  pickerArmed = true;
  el('picker').click();
}

// ---- picking ----
el('drop').onclick = function () {
  if (!state) return;
  if (expired()) return showExpired();
  if (isMobileHost()) return openExternalUploader();
  armInlinePicker();
};
el('drop').ondragover = function (e) { e.preventDefault(); el('drop').style.borderColor = 'var(--accent, #7c6cff)'; };
el('drop').ondragleave = function () { el('drop').style.borderColor = 'var(--border)'; };
el('drop').ondrop = function (e) {
  e.preventDefault();
  el('drop').style.borderColor = 'var(--border)';
  addFiles(e.dataTransfer && e.dataTransfer.files);
};
el('picker').onchange = function () {
  var files = el('picker').files;
  // iOS/WebKit cross-origin iframe: picker UI runs, selection is dropped → empty FileList.
  if (pickerArmed && (!files || !files.length)) {
    pickerArmed = false;
    el('notice').style.display = '';
    el('notice').innerHTML = ICONS.warn + ' In-chat picker could not receive the file on this device. Use the full-screen uploader instead.';
    el('actions').style.display = '';
    el('actions').innerHTML = '<button class="k-btn primary" id="btn-external" style="width:100%;min-height:44px">' + ICONS.upload + ' Open uploader</button>';
    el('btn-external').onclick = function (e) { e.preventDefault(); openExternalUploader(); };
    window.kolbo.notifySize();
    return;
  }
  pickerArmed = false;
  addFiles(files);
  el('picker').value = '';
};

function makeThumb(it) {
  if (it.kind === 'image') {
    try { it.thumb = URL.createObjectURL(it.file); } catch (e) {}
    return;
  }
  if (it.kind !== 'video') return;
  try {
    var url = URL.createObjectURL(it.file);
    var v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = url;
    var done = false;
    function snap() {
      if (done) return;
      try {
        var c = document.createElement('canvas');
        c.width = 68; c.height = 68;
        c.getContext('2d').drawImage(v, 0, 0, 68, 68);
        it.thumb = c.toDataURL('image/jpeg', 0.7);
        done = true;
        render();
      } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e2) {}
    }
    v.addEventListener('loadeddata', function () {
      try { v.currentTime = Math.min(0.25, (v.duration || 1) * 0.1); } catch (e) { snap(); }
    });
    v.addEventListener('seeked', snap);
    setTimeout(snap, 1500);
  } catch (e) {}
}

function addFiles(list) {
  if (!list || !state) return;
  if (expired()) return showExpired();
  var maxFiles = state.max_files || 20;
  var skipped = 0;
  for (var i = 0; i < list.length; i++) {
    // A rejected file never uploads, so it must not take a slot.
    if (items.filter(function (x) { return !x.fatal; }).length >= maxFiles) { skipped++; continue; }
    var f = list[i];
    var kind = classify(f);
    var it = { file: f, kind: kind, status: 'queued', pct: 0, url: null, err: null, id: nextItemId++, thumb: null };
    var allowedKinds = state.kinds && state.kinds.length ? state.kinds : ['image','video','audio','document'];
    if (!kind || allowedKinds.indexOf(kind) === -1) {
      it.status = 'error'; it.err = 'Unsupported file type'; it.fatal = true;
    } else {
      var capMb = (state.max_mb && state.max_mb[kind]) || 50;
      if (f.size > capMb * 1024 * 1024) { it.status = 'error'; it.err = kind + ' files are limited to ' + capMb + 'MB'; it.fatal = true; }
      else makeThumb(it);
    }
    items.push(it);
  }
  showNotice(skipped ? ICONS.warn + ' Only ' + maxFiles + ' file' + (maxFiles === 1 ? '' : 's') + ' per upload. ' + skipped + (skipped === 1 ? ' was' : ' were') + ' not added.' : '');
  render();
  pump();
}

// ---- upload queue ----
// The server takes a limited number of files per minute. Refused files go back
// in line and the queue continues by itself once the server's wait is over.
var holdTimer = 0;
function holdQueue(seconds) {
  clearTimeout(holdTimer);
  holdTimer = setTimeout(function () { holdTimer = 0; pump(); }, Math.min(Math.max(Number(seconds) || 60, 1), 120) * 1000);
}

function pump() {
  if (expired()) {
    // Waiting files can never start now. Left as "queued" they kept the card on
    // "Uploading..." and hid the button for the files that did finish.
    items.forEach(function (it) {
      if (it.status === 'queued') { it.status = 'error'; it.err = 'Upload window expired'; it.fatal = true; }
    });
    render();
    return showExpired();
  }
  if (holdTimer) return;
  while (active < CONCURRENCY) {
    var next = null;
    for (var i = 0; i < items.length; i++) { if (items[i].status === 'queued') { next = items[i]; break; } }
    if (!next) break;
    upload(next);
  }
}

function upload(it) {
  it.status = 'uploading';
  it.sent = false;
  active++;
  render();
  var fd = new FormData();
  fd.append('file', it.file, filenameFor(it));
  if (state.project_id) fd.append('project_id', state.project_id);
  var xhr = new XMLHttpRequest();
  xhr.open('POST', state.upload_url, true);
  xhr.setRequestHeader('Authorization', 'Bearer ' + state.token);
  // A stalled upload used to sit at N% forever: there was no timeout and no
  // ontimeout/onabort handler, only onload/onerror. A file above the CDN body
  // cap in front of the API dies exactly this way — the edge sees Content-Length,
  // kills the connection a few percent in, and the browser never reports it, so
  // the row froze at 1% with no error and no retry. Watch PROGRESS rather than
  // total elapsed time, so a genuinely slow large upload is never punished.
  // Once every byte is sent there is no more progress to watch, only a server
  // that checks and stores the file, so that part gets a much longer limit.
  var STALL_MS = 90000, ANSWER_MS = 600000;
  var lastTick = Date.now();
  var stalled = false;
  var watchdog = setInterval(function () {
    if (Date.now() - lastTick < (it.sent ? ANSWER_MS : STALL_MS)) return;
    stalled = true;
    clearInterval(watchdog);
    try { xhr.abort(); } catch (e) {}
  }, 5000);
  function settle() { clearInterval(watchdog); }
  xhr.upload.onprogress = function (e) {
    lastTick = Date.now();
    if (e.lengthComputable) { it.pct = Math.round((e.loaded / e.total) * 100); renderRow(it); }
  };
  xhr.upload.onload = function () { lastTick = Date.now(); it.sent = true; renderRow(it); };
  xhr.onabort = function () {
    settle();
    if (!stalled) return;
    active--;
    it.status = 'error';
    it.err = it.sent ? 'The server did not confirm this file. Check your media library before you retry.'
      : 'Upload stalled — the file may be too large for this connection';
    render();
    pump();
  };
  xhr.onload = function () {
    settle();
    active--;
    var res = null;
    try { res = JSON.parse(xhr.responseText); } catch (e) {}
    if (xhr.status >= 200 && xhr.status < 300 && res && res.success && res.media && res.media.url) {
      it.status = 'done';
      it.url = res.media.url;
      if (!it.thumb && res.media.thumbnail_url) it.thumb = res.media.thumbnail_url;
      // Each update replaces the previous one in the host, so every update
      // lists all finished files. Reference only: "Use" is what starts work.
      window.kolbo.updateModelContext('Upload card: files uploaded to the Kolbo media library so far, for reference:\\n' +
        items.filter(function (i) { return i.status === 'done'; }).map(fileLine).join('\\n')).catch(function () {});
    } else if (xhr.status === 429 && (it.waits || 0) < 3) {
      it.waits = (it.waits || 0) + 1;
      it.status = 'queued';
      holdQueue(res && res.retry_after_seconds);
    } else {
      it.waits = 0;
      it.status = 'error';
      it.err = (res && res.error) || ('Upload failed (' + xhr.status + ')');
      it.fatal = xhr.status === 415 || xhr.status === 413; // this type or size is refused every time
      // The server refused the ticket before our own clock ran out: same state
      // as expiry, and its message names one chat app.
      if (xhr.status === 401 && /ticket/i.test(it.err)) { it.status = 'queued'; state.expires_at = 1; }
    }
    render();
    pump();
  };
  xhr.onerror = function () {
    settle();
    active--;
    it.status = 'error';
    it.err = 'Network error — try the full-screen uploader';
    render();
    pump();
  };
  xhr.send(fd);
}

// ---- rendering ----
function progressHtml(it) { return '<span style="color:var(--text-muted)">' + (it.sent ? 'Processing…' : it.pct + '%') + '</span>'; }

function rowHtml(it) {
  var icon = it.kind && KINDS[it.kind] ? KINDS[it.kind].icon : ICONS.file;
  var right = '';
  if (it.status === 'queued') right = '<span style="color:var(--text-muted)">' + (holdTimer ? 'waiting' : 'queued') + '</span>';
  else if (it.status === 'uploading') right = progressHtml(it);
  else if (it.status === 'done') right = '<span style="color:var(--success-text)">' + ICONS.check + ' uploaded</span>';
  else if (!it.fatal) right = '<a href="#" data-retry="' + it.id + '" style="font-size:11px">retry</a>';
  // The reason sits under the name: beside it, a phone had no room left for the name.
  var reason = it.status === 'error'
    ? '<div class="k-error" style="padding:0;border:0;background:none;margin-top:4px">' + ICONS.x + ' <span dir="auto">' + esc(it.err || 'failed') + '</span></div>' : '';
  // On its way or done: nothing to take back here.
  var remove = it.status === 'queued' || it.status === 'error'
    ? '<button type="button" class="k-btn icon ghost" data-remove="' + it.id + '" aria-label="Remove ' + esc(filenameFor(it)) + '" title="Remove">' + ICONS.x + '</button>' : '';
  var bar = it.status === 'uploading'
    ? '<div style="height:3px;border-radius:2px;background:var(--surface);margin-top:5px;overflow:hidden"><div id="bar-' + it.id + '" style="height:100%;width:' + it.pct + '%;background:var(--accent,#7c6cff);transition:width .2s"></div></div>'
    : '';
  var left = it.thumb
    ? '<img data-thumb="' + it.id + '" src="' + it.thumb + '" alt="" style="width:34px;height:34px;object-fit:cover;border-radius:7px;flex:none;border:1px solid var(--border);background:var(--surface)">'
    : '<span style="width:34px;height:34px;display:inline-flex;align-items:center;justify-content:center;border-radius:7px;background:var(--surface);border:1px solid var(--border);color:var(--text-muted)">' + icon + '</span>';
  return '<div id="row-' + it.id + '" style="padding:8px 10px;border:1px solid var(--border);border-radius:10px;margin-bottom:6px;background:var(--surface)">' +
    '<div style="display:flex;align-items:center;gap:8px;min-height:36px;font-size:12.5px">' +
    left +
    '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" dir="auto" title="' + esc(filenameFor(it)) + '">' + esc(filenameFor(it)) + '</span>' +
    '<span style="color:var(--text-muted);font-size:11px">' + fmtSize(it.file.size) + '</span>' +
    '<span id="status-' + it.id + '" style="font-size:11.5px">' + right + '</span>' + remove +
    '</div>' + bar + reason + '</div>';
}

function renderRow(it) {
  var s = el('status-' + it.id);
  if (s && it.status === 'uploading') s.innerHTML = progressHtml(it);
  var b = el('bar-' + it.id);
  if (b) b.style.width = it.pct + '%';
}

function render() {
  el('rows').innerHTML = items.map(rowHtml).join('');
  Array.prototype.forEach.call(el('rows').querySelectorAll('[data-thumb]'), function (img) {
    img.onerror = function () {
      var id = Number(img.getAttribute('data-thumb'));
      for (var i = 0; i < items.length; i++) {
        if (items[i].id !== id) continue;
        if (items[i].url && img.src !== items[i].url) { img.src = items[i].url; return; }
        items[i].thumb = null;
      }
      render();
    };
  });
  Array.prototype.forEach.call(el('rows').querySelectorAll('[data-retry]'), function (a) {
    a.onclick = function (e) {
      e.preventDefault();
      var id = Number(a.getAttribute('data-retry'));
      for (var i = 0; i < items.length; i++) {
        if (items[i].id === id) { items[i].status = 'queued'; items[i].err = null; items[i].pct = 0; }
      }
      render();
      pump();
    };
  });
  Array.prototype.forEach.call(el('rows').querySelectorAll('[data-remove]'), function (b) {
    b.onclick = function () {
      var id = Number(b.getAttribute('data-remove'));
      items = items.filter(function (i) { return i.id !== id; });
      render();
    };
  });
  var done = items.filter(function (i) { return i.status === 'done'; });
  var fresh = done.filter(function (i) { return !i.handed; });
  var busy = items.some(function (i) { return i.status === 'uploading' || i.status === 'queued'; });
  var open = !expired(); // later the picker and the full-screen page would only refuse the file
  el('count-chip').style.display = items.length ? '' : 'none';
  el('count-chip').textContent = done.length + '/' + items.length + ' uploaded';
  if (fresh.length && !busy) {
    el('actions').style.display = '';
    el('actions').innerHTML = '<button class="k-btn primary" id="btn-use" style="min-height:44px">Use ' + (fresh.length === 1 ? 'this file' : 'these ' + fresh.length + ' files') + '</button>' +
      (open ? '<button class="k-btn ghost" id="btn-more">Add more</button>' +
      '<button class="k-btn ghost" id="btn-external">' + ICONS.open + ' Full-screen</button>' : '');
    el('btn-use').onclick = function () {
      if (fresh[0].handed) return;
      var hand = function (on) { fresh.forEach(function (i) { i.handed = on; }); };
      hand(true);
      var lines = fresh.map(fileLine);
      var text = 'Use these uploaded file(s):\\n' + lines.join('\\n');
      // A file added meanwhile owns the line below: keep its state on screen.
      var status = function (h) {
        handoverNote = '<span style="font-size:12px;color:var(--text-muted)">' + h + '</span>';
        render();
      };
      // A host that does not implement a ui/* method never answers it: the
      // promise hangs, and the old code had already printed "Sent"
      // while nothing reached the composer (Claude desktop over stdio). Bound
      // every attempt and fall through: insert into the prompt box first (the
      // user adds the instruction and sends), then send as a message, then a
      // copyable list so the URLs are never lost.
      var bounded = function (p, ms) {
        return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('no host reply')); }, ms); })]);
      };
      status('Adding to your message...');
      bounded(window.kolbo.insertText(text), 1500)
        .then(function () { status(ICONS.check + ' Added to your message. Add your instruction and send.'); })
        .catch(function () {
          return bounded(window.kolbo.sendMessage('I uploaded ' + fresh.length + ' file(s) to my Kolbo media library:\\n' + lines.join('\\n') + '\\nContinue with these files.'), 1500)
            .then(function () { status(ICONS.check + ' Sent. Continuing...'); });
        })
        .catch(function () {
          hand(false);
          el('actions').innerHTML =
            '<div style="font-size:12px;color:var(--text-muted);margin-bottom:6px">' + ICONS.warn + ' This host cannot fill the prompt box. Copy the URLs and paste them into your message:</div>' +
            '<textarea readonly style="width:100%;min-height:64px;font:11px/1.4 monospace;background:transparent;color:inherit;border:1px solid var(--border,#444);border-radius:8px;padding:6px">' + esc(lines.join('\\n')) + '</textarea>' +
            '<button class="k-btn primary" id="btn-copy" style="margin-top:6px">Copy URLs</button>';
          el('btn-copy').onclick = function () {
            var u = fresh.map(function (i) { return i.url; }).join('\\n');
            var ok = function () { el('btn-copy').textContent = 'Copied'; };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(ok, function () { window.kolbo.copyText(u).then(ok, function () {}); });
            else window.kolbo.copyText(u).then(ok, function () {});
          };
          window.kolbo.notifySize();
        });
    };
    if (open) el('btn-more').onclick = function () {
      if (isMobileHost()) openExternalUploader();
      else armInlinePicker();
    };
    if (open) el('btn-external').onclick = function (e) { e.preventDefault(); openExternalUploader(); };
  } else if (!items.length) {
    // Every row was removed: back to the first screen.
    if (open) startActions();
    else el('actions').innerHTML = '';
  } else if (done.length && !busy) {
    el('actions').innerHTML = handoverNote;
  } else {
    el('actions').style.display = '';
    var progress = holdTimer ? 'The upload limit was reached. The other files will continue by themselves.' : 'Uploading…';
    el('actions').innerHTML = (busy ? '<span style="font-size:12px;color:var(--text-muted)">' + progress + '</span>' : '') +
      (open ? '<button class="k-btn ghost" id="btn-external">' + ICONS.open + ' Full-screen uploader</button>' : '');
    if (open) el('btn-external').onclick = function (e) { e.preventDefault(); openExternalUploader(); };
  }
  window.kolbo.notifySize();
}

window.kolbo.onToolResult(function (result) {
  var sc = result.structuredContent || structured(result);
  if (sc && sc.widget === 'upload') return boot(sc);
  var card = document.querySelector('.k-card');
  if (card && !state) card.style.display = 'none';
  window.kolbo.notifySize();
});
`;

function uploadWidgetHtml() {
  return widgetPage({ title: 'Kolbo Upload', body: BODY, script: SCRIPT });
}

module.exports = { uploadWidgetHtml };

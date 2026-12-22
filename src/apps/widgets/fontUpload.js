'use strict';
const { widgetPage } = require('../html');

const BODY = `
<style>
/* The real control is the invisible file input: its focus shows on the drop box. */
#font:focus-visible + #drop { outline: 2px solid var(--brand); outline-offset: 2px; }
#status { margin: 12px 0 0; font-size: 12px; overflow-wrap: anywhere; }
#status:not(.k-error) { color: var(--text-muted); }
#status.k-error { color: var(--error-text, var(--text)); }
#status:empty { display: none; }
</style>
<div class="k-card">
  <div class="k-head"><span class="k-logo" id="logo"></span><span class="k-title">Upload to My Fonts</span><span class="k-spacer"></span></div>
  <div class="k-body">
    <input type="file" id="font" accept=".otf,.ttf,.woff2" aria-label="Choose font" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0,0,0,0)">
    <div id="drop" style="border:1.5px dashed var(--border);border-radius:12px;padding:22px 14px;text-align:center;cursor:pointer;transition:border-color .15s;-webkit-tap-highlight-color:transparent">
      <div id="drop-icon" style="font-size:26px;line-height:1;margin-bottom:8px;color:var(--text-muted)"></div>
      <div style="font-size:13px;font-weight:600">Click or drop a font here</div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:4px">One OTF, TTF or WOFF2 file, up to 5 MiB</div>
    </div>
    <p id="status" role="status"></p>
    <div class="k-actions" id="next" style="display:none"></div>
    <div class="k-actions"><button id="external" type="button" class="k-btn ghost"></button></div>
  </div>
</div>
`;

const SCRIPT = `
el('logo').innerHTML = KOLBO_LOGO;
el('drop-icon').innerHTML = ICONS.upload;
el('external').innerHTML = ICONS.open + ' Open browser upload';
var state;
var POLL_MS = 4000, POLL_LIMIT = 75; // about five minutes, then the assistant takes over
function say(text, failed) {
  el('status').className = failed ? 'k-error' : '';
  el('status').innerHTML = (failed ? ICONS.warn + ' ' : '') + (text ? '<span dir="auto">' + esc(text) + '</span>' : '');
  window.kolbo.notifySize();
}
function askAgain(text) { return String(text).replace(/[.\\s]+$/, '') + '. Ask the assistant for a new font upload card.'; }
function wait(ms) { return new Promise(function(done) { setTimeout(done, ms); }); }
// Background note for the assistant. A host may refuse it or never answer, so it
// must never decide what the card says about the upload itself.
function note(text) { window.kolbo.updateModelContext(text).catch(function() {}); }
// Same order as the media upload card: prompt box, sent message, text to copy.
function offer(message) {
  el('next').style.display = '';
  el('next').innerHTML = '<button type="button" class="k-btn primary" id="tell">Tell the assistant</button>';
  window.kolbo.notifySize();
  el('tell').onclick = function() {
    this.disabled = true;
    function bounded(p) { return Promise.race([p, wait(1500).then(function() { throw new Error('no host reply'); })]); }
    function done(text) { el('next').textContent = text; window.kolbo.notifySize(); }
    bounded(window.kolbo.insertText(message))
      .then(function() { done('Added to your message. Add your instruction and send.'); })
      .catch(function() { return bounded(window.kolbo.sendMessage(message)).then(function() { done('Sent. Continuing...'); }); })
      .catch(function() { done('Copy this into the chat: ' + message); });
  };
}
async function follow(data, name) {
  var id = data && data.id, misses = id ? 0 : 2;
  say('Uploaded. Preparing your font…');
  for (var i = 0; ; i++) {
    if (data && data.status === 'ready') {
      var ready = 'The font "' + name + '" is ready in My Fonts. font_id: ' + data.font_id;
      say(name + ' is ready in My Fonts.');
      note(ready);
      return offer(ready);
    }
    if (data && data.status === 'failed') return say(askAgain(data.error || 'This font could not be prepared'), true);
    if (misses > 1 || i === POLL_LIMIT) break;
    await wait(POLL_MS);
    data = null;
    try {
      var reply = await window.kolbo.callTool('get_font_upload_status', { upload_id: id }, 20000);
      if (reply && !reply.isError) data = (structured(reply) || {}).data;
    } catch(error) {}
    misses = data ? 0 : misses + 1;
  }
  say('Uploaded to My Fonts. Tell the assistant so it can check when the font is ready.');
  offer('I uploaded the font "' + name + '" to My Fonts.' + (id ? ' Check get_font_upload_status with upload_id ' + id + ' until it is ready.' : ''));
}
function lock(on) {
  el('font').disabled = on;
  el('external').disabled = on;
  el('external').style.display = on ? 'none' : '';
  el('drop').style.opacity = on ? '0.5' : '';
  el('drop').style.cursor = on ? 'default' : 'pointer';
}
window.kolbo.onToolResult(function(result) {
  var sc = result.structuredContent || structured(result);
  if (state) return;
  if (sc && sc.upload_url) { state = sc; lock(false); return say(''); }
  // No ticket: an error, or an app that gives the card only the result's text.
  var text = ((result.content || []).filter(function(c) { return c.type === 'text'; })[0] || {}).text;
  if (!text) return;
  lock(true);
  say(result.isError ? text.slice(0, 300) : 'This upload card could not be prepared. Ask the assistant to upload the font another way.', true);
});
function endpoint() {
  if (!state) throw new Error('This card is still loading. Try again in a moment.');
  var url = {};
  try { url = new URL(state.upload_url); } catch(error) {}
  if (url.protocol !== 'https:' || !['api.kolbo.ai','upload-api.kolbo.ai'].includes(url.host) || url.pathname !== '/api/v1/fonts/ticket-upload' || url.search || url.hash || url.username || url.password) throw new Error('This card cannot upload from here. Ask the assistant to upload the font another way.');
  if (!Number.isFinite(Date.parse(state.expires_at)) || Date.now() >= Date.parse(state.expires_at)) throw new Error(askAgain('This upload window expired'));
  if (!/^[A-Za-z0-9_-]{43}$/.test(state.token)) throw new Error(askAgain('This upload card is not valid'));
  return url;
}
el('external').onclick = function() {
  try {
    var url = endpoint();
    url.pathname = '/api/v1/fonts/upload-ui';
    url.hash = 'ticket=' + encodeURIComponent(state.token);
    say('After uploading in the browser, come back and give the assistant the preparation ID shown there.');
    // The answer can come minutes later, when an upload from the card is already running.
    window.kolbo.openLink(url.href).catch(function() { if (!el('font').disabled) say('This app could not open the browser page. Choose the font here instead.', true); });
  } catch(error) { say(error.message, true); }
};
el('drop').onclick = function() { el('font').click(); };
el('drop').ondragover = function(e) { e.preventDefault(); if (!el('font').disabled) el('drop').style.borderColor = 'var(--brand)'; };
el('drop').ondragleave = function() { el('drop').style.borderColor = 'var(--border)'; };
el('drop').ondrop = function(e) {
  e.preventDefault();
  el('drop').style.borderColor = 'var(--border)';
  if (!el('font').disabled) take(e.dataTransfer && e.dataTransfer.files);
};
el('font').onchange = function() {
  var files = Array.prototype.slice.call(this.files);
  this.value = '';
  take(files);
};
async function take(files) {
  var file = files && files[0], url, response, result;
  if (!file) return;
  if (files.length > 1) return say('One font per card. Choose a single file.', true);
  if (!/\\.(otf|ttf|woff2)$/i.test(file.name) || file.size > 5242880 || !file.size) return say('Choose one OTF, TTF or WOFF2 font up to 5 MiB.', true);
  try { url = endpoint(); } catch(error) { return say(error.message, true); }
  // Never unlocked again: the server spends the one-use ticket before it reads
  // the file, so a second try from this card would only be refused.
  lock(true);
  say('Uploading font…');
  try {
    var body = new FormData(); body.append('file', file);
    response = await fetch(url.href, {method:'POST',headers:{Authorization:'Bearer '+state.token},body:body,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(65000)});
    result = await response.json();
  } catch(error) {} // dropped connection, timeout or an error page: its text helps nobody
  if (!response || !response.ok) return say(askAgain(result && typeof result.error === 'string' ? result.error : 'The upload did not finish'), true);
  var data = result && result.data;
  note('Font uploaded to My Fonts. Poll get_font_upload_status before generating: '+JSON.stringify(data));
  follow(data, file.name);
}
`;

function fontUploadWidgetHtml() {
  return widgetPage({ title: 'My Fonts', body: BODY, script: SCRIPT });
}
module.exports = { fontUploadWidgetHtml };

'use strict';
const { widgetPage } = require('../html');
function fontUploadWidgetHtml() {
  return widgetPage({ title: 'My Fonts', body: '<div class="k-card"><div class="k-head">Upload to My Fonts</div><div class="k-body"><p>One OTF, TTF or WOFF2 file · up to 5 MiB</p><input id="font" type="file" accept=".otf,.ttf,.woff2" aria-label="Choose font"><button id="external" type="button">Open browser upload</button><p id="status" role="status"></p><div class="k-actions" id="next" style="display:none"></div></div></div>', script: `
var state;
var POLL_MS = 4000, POLL_LIMIT = 75; // about five minutes, then the assistant takes over
function say(text) { el('status').textContent = text; window.kolbo.notifySize(); }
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
    if (data && data.status === 'failed') return say(askAgain(data.error || 'This font could not be prepared'));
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
function lock(on) { el('font').disabled = on; el('external').disabled = on; }
window.kolbo.onToolResult(function(result) {
  var sc = result.structuredContent || structured(result);
  if (state) return;
  if (sc && sc.upload_url) { state = sc; lock(false); return say(''); }
  // No ticket: an error, or an app that gives the card only the result's text.
  var text = ((result.content || []).filter(function(c) { return c.type === 'text'; })[0] || {}).text;
  if (!text) return;
  lock(true);
  say(result.isError ? text.slice(0, 300) : 'This upload card could not be prepared. Ask the assistant to upload the font another way.');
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
    window.kolbo.openLink(url.href).catch(function() { say('This app could not open the browser page. Choose the font here instead.'); });
  } catch(error) { say(error.message); }
};
el('font').onchange = async function() {
  var file = this.files[0], url, response, result;
  if (!file) return;
  this.value = '';
  if (!/\\.(otf|ttf|woff2)$/i.test(file.name) || file.size > 5242880 || !file.size) return say('Choose one OTF, TTF or WOFF2 font up to 5 MiB.');
  try { url = endpoint(); } catch(error) { return say(error.message); }
  // Never unlocked again: the server spends the one-use ticket before it reads
  // the file, so a second try from this card would only be refused.
  lock(true);
  say('Uploading font…');
  try {
    var body = new FormData(); body.append('file', file);
    response = await fetch(url.href, {method:'POST',headers:{Authorization:'Bearer '+state.token},body:body,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(65000)});
    result = await response.json();
  } catch(error) {} // dropped connection, timeout or an error page: its text helps nobody
  if (!response || !response.ok) return say(askAgain(result && typeof result.error === 'string' ? result.error : 'The upload did not finish'));
  var data = result && result.data;
  note('Font uploaded to My Fonts. Poll get_font_upload_status before generating: '+JSON.stringify(data));
  follow(data, file.name);
};` });
}
module.exports = { fontUploadWidgetHtml };

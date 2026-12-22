'use strict';

const { widgetPage } = require('../html');

/**
 * Transcript widget — transcribe_audio results.
 *
 * structuredContent: {
 *   widget: 'transcript', phase: 'completed'|'generating'|'failed',
 *   generation_id, poll_tool, text, duration, audio_url, srt_url,
 *   word_by_word_srt_url, txt_url, credits_used, error,
 *   open_url  // "Open in Kolbo" session deep link (optional)
 * }
 */

const BODY = `
<div class="k-card">
  <div class="k-head">
    <span class="k-logo" id="logo"></span>
    <span class="k-title">Transcription</span>
    <span class="k-spacer"></span>
    <span class="k-chip" id="phase-chip" style="display:none"></span>
  </div>
  <div class="k-body">
    <div id="player"></div>
    <div id="stage" class="k-empty">Loading…</div>
    <div class="k-actions" id="actions"></div>
  </div>
  <div class="k-footer">
    <span>ElevenLabs Scribe v3 · <a href="#" id="kolbo-link">Kolbo.AI</a></span>
    <span class="k-credits" id="credits"></span>
  </div>
</div>
`;

const SCRIPT = `
el('logo').innerHTML = KOLBO_LOGO + '<span>Kolbo</span>';
el('kolbo-link').onclick = function (e) { e.preventDefault(); window.kolbo.openLink((state && state.open_url) || 'https://app.kolbo.ai'); };
var state = null, pollTimer = null, originArgs = {}, gotResult = false;

function showBusy() {
  el('phase-chip').style.display = '';
  el('phase-chip').innerHTML = '<span class="k-spin"></span>Transcribing';
  el('stage').innerHTML = '<div class="k-skel video" style="min-height:80px"></div>';
  el('stage').classList.remove('k-empty');
  window.kolbo.notifySize();
}

// Wait with the first status check until the card is on screen, like the
// generation card does: opening a chat with many old transcripts must not send
// a check for each of them at once. Once seen, a card keeps checking.
var seen = false, whenSeenFns = [];
function releaseSeen() {
  if (seen) return;
  seen = true;
  whenSeenFns.splice(0).forEach(function (f) { f(); });
}
function whenSeen(f) { if (seen) f(); else whenSeenFns.push(f); }
(function () {
  if (!window.IntersectionObserver) return releaseSeen();
  var fired = false;
  var io = new IntersectionObserver(function (entries) {
    fired = true;
    if (!entries.some(function (e) { return e.isIntersecting; })) return;
    io.disconnect();
    releaseSeen();
  }, { rootMargin: '400px' });
  io.observe(document.querySelector('.k-card'));
  // A host where the observer never reports must not strand the card.
  setTimeout(function () { if (!fired) releaseSeen(); }, 8000);
})();

function boot(sc) {
  if (!sc) return;
  clearTimeout(pollTimer);
  state = sc;
  el('credits').textContent = sc.credits_used != null ? fmtCredits(sc.credits_used) : '';
  if (sc.phase === 'generating') {
    showBusy();
    whenSeen(function () {
      if (state.phase !== 'generating') return;
      clearTimeout(pollTimer);
      pollTimer = setTimeout(poll, 5000);
    });
    return;
  }
  if (sc.phase === 'failed') {
    el('phase-chip').style.display = 'none';
    el('stage').innerHTML = '<div class="k-error">' + ICONS.warn + ' ' + esc(String(sc.error || 'Transcription failed').replace(/\\s*\\[[A-Z_]+\\]/g, '')) + '</div>';
    return;
  }
  el('phase-chip').style.display = '';
  el('phase-chip').textContent = sc.duration ? fmtDur(sc.duration) : 'Done';
  if (sc.audio_url) {
    el('player').innerHTML = '<audio src="' + esc(sc.audio_url) + '" controls style="width:100%;height:36px;margin-bottom:10px"></audio>';
    // A link the card may not load (another site) or an expired file: no player
    // beats a play button that does nothing. The transcript is unaffected.
    el('player').querySelector('audio').addEventListener('error', function () { el('player').innerHTML = ''; window.kolbo.notifySize(); });
  }
  el('stage').classList.remove('k-empty');
  el('stage').innerHTML = '<div style="max-height:280px;overflow-y:auto;padding:10px 12px;border-radius:10px;' +
    'background:var(--surface);border:1px solid var(--border);font-size:12.5px;color:var(--text-muted);white-space:pre-wrap">' +
    linesHTML(sc.text || '(empty transcript)') + '</div>';
  var a = [];
  if (sc.srt_url) a.push('<button class="k-btn primary" data-url="' + esc(sc.srt_url) + '">' + ICONS.download + ' SRT</button>');
  if (sc.word_by_word_srt_url) a.push('<button class="k-btn" data-url="' + esc(sc.word_by_word_srt_url) + '">' + ICONS.download + ' Word-by-word SRT</button>');
  if (sc.txt_url) a.push('<button class="k-btn" data-url="' + esc(sc.txt_url) + '">' + ICONS.download + ' TXT</button>');
  a.push('<button class="k-btn ghost" id="btn-copy">Copy text</button>');
  el('actions').innerHTML = a.join('');
  Array.prototype.forEach.call(el('actions').querySelectorAll('[data-url]'), function (b) {
    b.onclick = function () { window.kolbo.openLink(downloadUrl(b.getAttribute('data-url'))); };
  });
  var copyBtn = el('btn-copy');
  if (copyBtn) copyBtn.onclick = function () {
    writeClipboard(state.text || '').then(function (ok) {
      copyBtn.innerHTML = ok ? ('Copied ' + ICONS.check) : 'Could not copy';
      setTimeout(function () { copyBtn.innerHTML = 'Copy text'; }, 1600);
    });
  };
  window.kolbo.notifySize();
}

// Out of credits: the answer is the plans payload, but apps mount the card the tool
// declares, which is this one (see renderOutOfCredits in the generation card).
function outOfCredits(sc) {
  clearTimeout(pollTimer);
  state = sc;
  el('phase-chip').style.display = '';
  el('phase-chip').textContent = 'Out of credits';
  el('stage').classList.remove('k-empty');
  var why = String(sc.error || 'Your account does not have enough Kolbo credits.').replace(/\\s*\\[[A-Z_]+\\]/g, '');
  el('stage').innerHTML = '<div class="k-error">' + ICONS.warn + ' <span>' + esc(why + ' Nothing was transcribed or charged.') + '</span></div>';
  var url = sc.pack_url || sc.pricing_url;
  el('actions').innerHTML = url ? '<button class="k-btn primary" id="credits-btn">Get credits ' + ICONS.open + '</button>' : '';
  if (url) el('credits-btn').onclick = function () { window.kolbo.openLink(url); };
  window.kolbo.notifySize();
}

var pollStart = 0, pollErrors = 0, refusals = 0;
var MAX_POLL_MS = 35 * 60 * 1000, MAX_POLL_ERRORS = 30;
// Count one failed check; true when it is time to stop. The generation card's rule: a refused
// check (no such job, signed out) will be refused again, a server error may pass.
function shouldStopChecking(why, httpStatus) {
  var refused = [401, 403, 404].indexOf(httpStatus) !== -1 || /not found|KOLBO_AUTH_EXPIRED/i.test(why);
  refusals = refused ? refusals + 1 : 0;
  return ++pollErrors >= MAX_POLL_ERRORS || refusals >= 3;
}
function checkFailedText(why) {
  why = why.replace(/\\s*\\[[A-Z_]+\\]/g, '').trim();
  if (why && !/[.!?]$/.test(why)) why += '.';
  return why ? 'Kolbo could not check this transcription. ' + why : 'Tracking paused. The transcription may still be running.';
}
// Some hosts accept a card's tool call and never answer it. A status read takes
// about a second, so after this long say so instead of spinning. The request stays
// open and polling goes on: a late answer still finishes the card.
var SILENT_HOST_MS = 30000, hostSilent = false;
function showSilentHost() {
  hostSilent = true;
  el('phase-chip').style.display = '';
  el('phase-chip').textContent = 'No updates here';
  el('stage').innerHTML = '<div class="k-error">' + ICONS.clock + ' This app is not sending updates to the card. Your transcript may already be ready in Kolbo.</div>';
  el('actions').innerHTML = '<button class="k-btn primary" id="transcript-open">' + ICONS.open + ' Open in Kolbo</button>';
  el('transcript-open').onclick = function () { window.kolbo.openLink((state && state.open_url) || 'https://app.kolbo.ai'); };
  window.kolbo.notifySize();
}
function poll() {
  if (!pollStart) pollStart = Date.now();
  if ((Date.now() - pollStart) > MAX_POLL_MS) {
    return trackingIssue('This transcription is still running longer than the tracking window. Do not retry it — any completed result will appear in your Kolbo library.');
  }
  // Quick status read; see schedulePoll in the generation widget for why.
  var args = Object.assign({}, state.status_args || { generation_id: state.generation_id }, { wait: false });
  delete args.wait_seconds;
  var answered = false;
  var silentTimer = setTimeout(function () {
    if (!answered && state && state.phase === 'generating') showSilentHost();
  }, SILENT_HOST_MS);
  window.kolbo.callTool(state.poll_tool || 'get_generation_status', args)
    .then(function (res) {
      answered = true; clearTimeout(silentTimer);
      var st = structured(res) || {};
      var s = st.state || st.phase;
      if ((res && res.isError) || st.success === false || (st.error && !s) || s === 'unknown') {
        var said = res && res.isError ? (res.content || []).map(function (c) { return c.text || ''; }).join(' ') : '';
        var why = String(st.error || said).slice(0, 300);
        if (shouldStopChecking(why, st.http_status)) return trackingIssue(checkFailedText(why));
        pollTimer = setTimeout(poll, pollDelay()); return;
      }
      if (s === 'completed') {
        var r = st.result || st;
        boot(Object.assign({}, state, r, { phase: 'completed', credits_used: st.credits_used }));
      } else if (s === 'failed' || s === 'cancelled') {
        boot(Object.assign({}, state, { phase: 'failed', error: st.error }));
      } else {
        pollErrors = refusals = 0;
        if (hostSilent) { hostSilent = false; el('actions').innerHTML = ''; showBusy(); }
        pollTimer = setTimeout(poll, pollDelay());
      }
    }).catch(function (error) {
      answered = true; clearTimeout(silentTimer);
      if (state && state.phase !== 'generating') return;
      if (++pollErrors >= MAX_POLL_ERRORS) return trackingIssue('Tracking paused after repeated connection errors. The transcription may still be running.');
      pollTimer = setTimeout(poll, pollDelay());
    });
}

function pollDelay() {
  // Quick reads every 5s (transcripts run minutes); failures back off
  // exponentially, capped at 30s, plus jitter so cards don't fire in lockstep.
  return Math.min(5000 * Math.pow(2, pollErrors), 30000) + Math.floor(Math.random() * 1000);
}

function trackingIssue(msg) {
  clearTimeout(pollTimer);
  el('phase-chip').style.display = '';
  el('phase-chip').textContent = 'Tracking paused';
  el('stage').classList.remove('k-empty');
  el('stage').innerHTML = '<div class="k-error">' + ICONS.clock + ' ' + esc(msg) + '</div>';
  el('actions').innerHTML = '<button class="k-btn primary" id="transcript-status">' + ICONS.clock + ' Check status</button>';
  // Resume tracking in place (same generation id, never a resubmit).
  el('transcript-status').onclick = function () {
    if (!state) return;
    pollErrors = refusals = pollStart = 0;
    el('actions').innerHTML = '';
    boot(Object.assign({}, state, { phase: 'generating' }));
  };
  window.kolbo.notifySize();
}

window.kolbo.onToolResult(function (result) {
  gotResult = true;
  var sc = result.structuredContent || structured(result);
  if (sc && sc.widget === 'plans') return outOfCredits(sc);
  // Only boot on a real widget contract (phase present). A text-JSON
  // fallback like { status: 'submitted' } has no phase and would render a
  // bogus "(empty transcript)" completed view.
  if (sc && (sc.phase || sc.widget === 'transcript')) return boot(sc);
  if (sc && (typeof sc.text === 'string' || sc.srt_url || sc.txt_url)) {
    return boot(Object.assign({}, sc, {
      widget: 'transcript', phase: 'completed',
      audio_url: originArgs.source && /^https?:\\/\\//i.test(originArgs.source) ? originArgs.source : undefined
    }));
  }
  var txt = '';
  try { txt = (result.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join(' '); } catch (e) {}
  if (/timed out|timeout/i.test(txt)) return trackingIssue(resultText(result) || 'Tracking timed out.');
  if (result.isError || /error|failed/i.test(txt)) {
    el('phase-chip').style.display = 'none';
    el('stage').classList.remove('k-empty');
    el('stage').innerHTML = '<div class="k-error">' + ICONS.warn + ' ' + esc(resultText(result) || 'Transcription failed') + '</div>';
    window.kolbo.notifySize();
    return;
  }
  // No usable data — collapse instead of a dead "Loading…" card.
  var card = document.querySelector('.k-card');
  if (card) card.style.display = 'none';
  window.kolbo.notifySize();
});
// The call itself waits for the transcript, so show progress while it runs.
window.kolbo.onToolInput(function (args) { originArgs = args || {}; if (!gotResult) showBusy(); });
`;

function transcriptWidgetHtml() {
  return widgetPage({ title: 'Kolbo Transcription', body: BODY, script: SCRIPT });
}

module.exports = { transcriptWidgetHtml };

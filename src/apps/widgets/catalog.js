'use strict';

const { widgetPage } = require('../html');

/**
 * Model catalog widget — list_models.
 *
 * structuredContent: {
 *   widget: 'catalog', title,
 *   groups: [{ name: 'Video Generation', models: [{ name, icon, description,
 *     chips: ['5–12s', '4K', 'audio'], use_hint }] }]
 * }
 */

const BODY = `
<div class="k-card">
  <div class="k-head">
    <span class="k-logo" id="logo"></span>
    <span class="k-title" id="title"></span>
    <span class="k-spacer"></span>
    <button class="k-chip" id="collapse" style="display:none;padding:6px 12px;font-family:inherit;cursor:pointer">Collapse</button>
  </div>
  <div class="k-body" id="stage"><div class="k-empty">Loading…</div></div>
  <div class="k-footer"><span>Powered by <a href="#" id="kolbo-link">Kolbo.AI</a></span></div>
</div>
`;

const SCRIPT = `
el('logo').innerHTML = KOLBO_LOGO + '<span>Kolbo</span>';
el('kolbo-link').onclick = function (e) { e.preventDefault(); window.kolbo.openLink('https://app.kolbo.ai'); };
var state = null;
var group = 0; // the kind on screen: all of them at once made a card several screens tall

el('collapse').innerHTML = ICONS.chevronUp + ' Collapse';
el('collapse').onclick = function () { state.compact = true; boot(state); };

function boot(sc) {
  if (!sc || !sc.groups || !sc.groups.length) return false;
  if (state !== sc) group = 0;
  state = sc;
  el('title').textContent = sc.title || 'AI Models';
  el('collapse').style.display = sc.compact ? 'none' : '';
  // Internal lookup (Claude checking caps mid-task): a full catalog card would
  // be chat spam, an empty card would look broken. One expandable row instead.
  if (sc.compact) {
    el('stage').innerHTML = '<div class="k-audio-row" id="expand" role="button" tabindex="0" style="cursor:pointer;padding:8px">' +
      '<div class="k-audio-meta"><div class="k-audio-title" style="font-size:12px">Kolbo AI models</div>' +
      '<div class="k-audio-sub" style="font-size:10.5px">Tap to browse what you can generate</div></div>' +
      '<span class="k-chip" style="flex:none;padding:2px 7px;font-size:10px">Browse</span></div>';
    el('expand').onclick = function () { sc.compact = false; boot(sc); };
    window.kolbo.notifySize();
    return true;
  }
  var models = sc.groups[group].models;
  el('stage').innerHTML = (sc.groups.length > 1
    ? '<div class="k-chips">' + sc.groups.map(function (g, gi) {
        return '<button class="k-chip' + (gi === group ? ' brand' : '') + '" data-g="' + gi + '" aria-pressed="' + (gi === group) +
          '" style="padding:6px 12px;font-family:inherit;cursor:pointer">' + esc(g.name) + '</button>';
      }).join('') + '</div>'
    : '<div style="font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--text-faint);margin-bottom:6px">' + esc(sc.groups[0].name) + '</div>') +
    models.map(function (m, mi) {
      return '<div class="k-audio-row" data-m="' + mi + '" role="button" tabindex="0" style="cursor:pointer;padding:6px 8px;margin-bottom:4px">' +
        (m.icon ? '<img class="k-audio-art" style="width:24px;height:24px;border-radius:6px" src="' + esc(liveIconUrl(m.icon)) + '" data-mono="' + esc(m.name) + '">'
                : '<span style="flex:none">' + monogram(m.name) + '</span>') +
        '<div class="k-audio-meta"><div class="k-audio-title" style="font-size:12px">' + esc(m.name) + '</div>' +
        (m.description ? '<div class="k-audio-sub" style="font-size:10.5px">' + esc(m.description) + '</div>' : '') + '</div>' +
        '<div style="display:flex;gap:4px;flex:none">' + (m.chips || []).slice(0, 3).map(function (c) {
          return '<span class="k-chip" style="padding:2px 7px;font-size:10px">' + esc(c) + '</span>';
        }).join('') + '</div></div>';
    }).join('');
  Array.prototype.forEach.call(document.querySelectorAll('[data-g]'), function (b) {
    b.onclick = function () { group = +b.getAttribute('data-g'); boot(state); };
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-m]'), function (row) {
    row.onclick = function () {
      var m = models[+row.getAttribute('data-m')];
      toChat(row, m.identifier || m.name || '', m.name, false);
    };
  });
  window.kolbo.notifySize();
  return true;
}

window.kolbo.onToolResult(function (result) {
  // NB: no text fallback here. The old second operand called a structured()
  // that was never defined, so on any host sending no structuredContent this
  // threw a ReferenceError and the card sat on Loading instead of collapsing.
  if (boot(result.structuredContent)) return;
  // No catalog data reached the iframe (host/version mismatch, or a filter
  // that matched nothing) — collapse instead of showing a dead card.
  var card = document.querySelector('.k-card');
  if (card) card.style.display = 'none';
  window.kolbo.notifySize();
});
`;

function catalogWidgetHtml() {
  return widgetPage({ title: 'Kolbo Models', body: BODY, script: SCRIPT });
}

module.exports = { catalogWidgetHtml };

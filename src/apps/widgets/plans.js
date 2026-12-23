'use strict';

const { widgetPage } = require('../html');

/**
 * Plans / upgrade widget — shown by `show_plans`, and by any generation the
 * server refused for credits.
 *
 * Rendered NATIVELY from structuredContent. It used to iframe
 * app.kolbo.ai/pricing/embed, which needs `frameDomains` in the widget CSP —
 * OpenAI rejected the ChatGPT app for exactly that on 2026-09-06 ("frameDomains
 * is reserved for limited cases where embedding a third-party experience is
 * essential"). Prices here are the live, promo-adjusted numbers the server
 * fetched from /v1/account/plans at call time; Buy/Subscribe open
 * https://app.kolbo.ai/pricing in a new tab — Stripe and the user's session
 * never run inside a host iframe.
 *
 * structuredContent contract:
 * {
 *   widget: 'plans',
 *   reason: 'insufficient_credits' | 'requested',
 *   balance, required, shortfall,     // when reason === 'insufficient_credits'
 *   current_plan: { key, name },
 *   plans:        [{ key, name, interval, credits, price, original_price,
 *                    discount_percent, promo_text, currency, top_up_discount }],
 *   credit_packs: [{ …, subscriber_price, is_subscriber }],
 *   pricing_url,
 *   // insufficient_credits only — leads the card (packs out-convert plans
 *   // for users who just ran out); every URL carries MCP attribution tags:
 *   recommended_pack: { …pack, covers_shortfall, url } | null,
 *   pack_url, home_url
 * }
 */

const BODY = `
<div class="k-card" id="card">
  <div class="k-head">
    <span class="k-logo" id="logo"></span>
    <span class="k-title" id="tool-title">Plans</span>
    <span class="k-spacer"></span>
    <span class="k-chip" id="balance-chip" style="display:none"></span>
  </div>
  <div class="k-body">
    <div class="k-error" id="notice" style="display:none"></div>
    <div id="stage"></div>
    <div class="k-actions" id="actions"></div>
  </div>
  <div class="k-footer">
    <span>Powered by <a href="#" id="kolbo-link">Kolbo.AI</a></span>
  </div>
</div>
`;

const SCRIPT = `
var state = null;
var interval = 'month';

el('logo').innerHTML = KOLBO_LOGO + '<span>Kolbo</span>';
function homeUrl() { return (state && state.home_url) || 'https://app.kolbo.ai'; }
el('kolbo-link').onclick = function (e) { e.preventDefault(); window.kolbo.openLink(homeUrl()); };
// Own handler so the shared untagged logo link (html.js) never fires here.
el('logo').onclick = function (e) { e.stopPropagation(); window.kolbo.openLink(homeUrl()); };

function pricingUrl() {
  return (state && state.pricing_url) || 'https://app.kolbo.ai/pricing?upgrade_entry=mcp_plans_card';
}
function packUrl() { return (state && state.pack_url) || pricingUrl(); }
function money(v, currency) {
  if (v == null || isNaN(v)) return '';
  var sym = { usd: '$', eur: '\u20ac', gbp: '\u00a3', ils: '\u20aa' }[String(currency || 'usd').toLowerCase()] || '';
  var n = Number(v);
  return sym + (Math.round(n) === n ? String(n) : n.toFixed(2));
}
function fmtCredits(n) { return n == null ? '' : Number(n).toLocaleString('en-US'); }
function isAnnual(p) { return /^(year|annual|yearly)/i.test(String(p.interval || '')); }
// Plan credits are a MONTHLY grant, on personal annual plans too. Only the
// organization annual plan gets the whole year's credits at once.
function yearOfCredits(p) { return isAnnual(p) && /(^|[^a-z])org/i.test(p.key + ' ' + p.name); }

function isCurrent(p) {
  var c = state.current_plan;
  return !!c && (c.key && p.key ? c.key === p.key : !!c.name && c.name === p.name);
}
// What moving to this plan is. By monthly credits: prices mix monthly and yearly
// totals. '' = no button. A current plan that is not on the list says nothing.
function planMove(p) {
  var now = (state.plans || []).filter(isCurrent)[0];
  var per = function (x) { return x.credits / (yearOfCredits(x) ? 12 : 1); };
  if (!now || now.credits == null || p.credits == null || per(p) > per(now)) return 'Upgrade';
  if (p.price != null && !Number(p.price)) return '';
  return per(p) === per(now) && isAnnual(p) && !isAnnual(now) ? 'Switch to annual' : 'View plan';
}

function planCard(p, opts) {
  var current = isCurrent(p);
  var pricing = '<div class="k-plan-pricing"><span class="k-plan-price">' + esc(money(p.price, p.currency)) + '</span>' +
    (p.original_price != null && p.original_price !== p.price ? '<span class="k-plan-was">' + esc(money(p.original_price, p.currency)) + '</span>' : '') +
    (opts.pack ? '' : '<span class="k-plan-note">/ ' + (isAnnual(p) ? 'year' : 'month') + '</span>') + '</div>';
  var badge = current ? '<span class="k-plan-badge current">Current plan</span>'
    : (p.discount_percent ? '<span class="k-plan-badge">' + esc(String(p.discount_percent)) + '% off</span>' : '');
  var note = p.promo_text ? '<div class="k-plan-note">' + esc(p.promo_text) + '</div>'
    : (opts.pack && p.is_subscriber && p.subscriber_price != null ? '<div class="k-plan-note">Subscriber price applied</div>' : '')
      + (!opts.pack && p.top_up_discount ? '<div class="k-plan-note">Cheaper credit packs included</div>' : '');
  if (opts.lead) note += '<div class="k-plan-note">One-time top-up, no subscription</div>';
  var move = opts.pack ? 'Buy pack' : planMove(p);
  var primary = opts.pack ? opts.lead : !state.recommended_pack && move !== 'View plan';
  var cta = current || !move ? '' : '<button class="k-btn ' + (primary ? 'primary' : 'ghost') + '" data-open="' + (opts.pack ? 'pack' : 'plan') + '">' + move + ' ' + ICONS.open + '</button>';
  return '<div class="k-plan' + (current ? ' current' : '') + '">' +
    '<div class="k-plan-top"><span class="k-plan-name">' + esc(p.name || p.key || 'Plan') + '</span>' + badge + '</div>' +
    (p.credits != null ? '<div class="k-plan-credits">' + ICONS.sparkle + ' ' + esc(fmtCredits(p.credits)) + ' credits' + (opts.pack ? '' : ' / ' + (yearOfCredits(p) ? 'year' : 'month')) + '</div>' : '') +
    pricing + note + cta + '</div>';
}

function renderStage() {
  var plans = (state.plans || []).filter(function (p) { return p && (p.price != null || p.credits != null); });
  var lead = state.recommended_pack;
  var packs = (state.credit_packs || []).filter(function (p) { return p && p.price != null && !(lead && lead.key != null && p.key === lead.key); });
  var monthly = plans.filter(function (p) { return !isAnnual(p); });
  var annual = plans.filter(isAnnual);
  var hasToggle = monthly.length && annual.length;
  var shown = hasToggle ? (interval === 'year' ? annual : monthly) : plans;
  var html = '';
  if (lead) {
    html += '<div class="k-pack-head">Quickest fix</div><div class="k-plan-grid">' + planCard(lead, { pack: true, lead: true }) + '</div>' +
      '<div class="k-pack-head">Or upgrade your plan</div>';
  }
  if (hasToggle) {
    html += '<div class="k-plan-toggle">' +
      '<button class="k-toggle-btn' + (interval === 'month' ? ' active' : '') + '" data-interval="month">Monthly</button>' +
      '<button class="k-toggle-btn' + (interval === 'year' ? ' active' : '') + '" data-interval="year">Annual</button></div>';
  }
  if (shown.length) html += '<div class="k-plan-grid">' + shown.map(function (p) { return planCard(p, {}); }).join('') + '</div>';
  if (packs.length) {
    var packHtml = '<div class="k-pack-head">' + (lead ? 'Other credit packs' : 'Credit packs') + '</div><div class="k-plan-grid">' +
      packs.map(function (p) { return planCard(p, { pack: true }); }).join('') + '</div>';
    // Out of credits: a one-time pack solves it now, so it goes above the plans.
    html = !lead && state.reason === 'insufficient_credits' ? packHtml + (html && '<div class="k-pack-head">Plans</div>' + html) : html + packHtml;
  }
  if (!html) html = '<div class="k-plan-note">Live plans and prices are on the Kolbo pricing page.</div>';
  el('stage').innerHTML = html;
  var btns = el('stage').querySelectorAll('[data-interval]');
  for (var i = 0; i < btns.length; i++) btns[i].onclick = function () { interval = this.getAttribute('data-interval'); renderStage(); window.kolbo.notifySize(); };
  var opens = el('stage').querySelectorAll('[data-open]');
  for (var j = 0; j < opens.length; j++) opens[j].onclick = function () { window.kolbo.openLink(this.getAttribute('data-open') === 'pack' ? packUrl() : pricingUrl()); };
}

function boot(sc) {
  if (!sc) return;
  state = sc;
  el('tool-title').textContent = sc.reason === 'insufficient_credits' ? 'Out of credits' : 'Plans';

  if (sc.balance != null && !isNaN(sc.balance)) {
    var chip = el('balance-chip');
    chip.style.display = '';
    chip.innerHTML = ICONS.sparkle + ' ' + Number(sc.balance).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' credits left';
  }

  if (sc.reason === 'insufficient_credits') {
    var need = sc.shortfall != null ? sc.shortfall
      : (sc.required != null && sc.balance != null ? Math.max(0, sc.required - sc.balance) : null);
    need = Math.ceil(need - 1e-6); // whole credits; the margin absorbs float noise
    el('notice').style.display = '';
    el('notice').innerHTML = ICONS.warn + ' ' +
      esc(need ? ('That generation needs ' + fmtCredits(need) + ' more credit' + (need === 1 ? '' : 's') + '.')
               : 'That generation needs more credits than you have left.');
  }

  renderStage();
  renderActions();
  window.kolbo.notifySize();
}

function renderActions() {
  el('actions').innerHTML =
    '<button class="k-btn ghost" id="btn-pricing">See all plans ' + ICONS.open + '</button>';
  el('btn-pricing').onclick = function () { window.kolbo.openLink(pricingUrl()); };
}

function onResult(result) {
  var sc = result.structuredContent || structured(result);
  if (sc && (sc.widget === 'plans' || !result.isError)) return boot(sc);
  if (state) return;
  el('stage').innerHTML = '<div class="k-error">' + ICONS.warn + ' <span>' + esc('Plans could not be loaded. ' + (result.isError ? resultText(result) : '')) + '</span></div>';
  renderActions();
  window.kolbo.notifySize();
}
window.kolbo.onToolResult(onResult);
window.kolbo.onToolInput(function () {
  if (state) return;
  el('stage').innerHTML = '<div class="k-skel square" style="min-height:240px"></div>';
  window.kolbo.notifySize();
});
window.kolbo.ready(function (ctx) {
  var info = ctx && ctx.toolInfo;
  if (!state && info && info.result) onResult(info.result);
});
`;

function plansWidgetHtml() {
  return widgetPage({ title: 'Kolbo Plans', body: BODY, script: SCRIPT });
}

module.exports = { plansWidgetHtml };

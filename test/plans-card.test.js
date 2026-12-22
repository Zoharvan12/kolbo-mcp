'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./card-host');

// Names, keys and credits of the live catalog. `credits` is a monthly grant on personal
// annual plans; only the organization annual plan gets the whole year at once.
const PLANS = [
  { key: 'free-plan', name: 'Free', interval: 'month', credits: 50, price: 0 },
  { key: 'lite-plan', name: 'Lite', interval: 'month', credits: 2500, price: 27 },
  { key: 'professional-plan', name: 'Professional', interval: 'month', credits: 9500, price: 89 },
  { key: 'professional-plan-2x', name: 'Professional 2x', interval: 'month', credits: 19000, price: 163.76 },
  { key: 'enterprise-org-monthly', name: 'Enterprise Organization (Monthly)', interval: 'month', credits: 20000, price: 800 },
  { key: 'lite-plan-annual', name: 'Lite (Annual)', interval: 'annual', credits: 2500, price: 259.2 },
  { key: 'professional-plan-annual', name: 'Professional (Annual)', interval: 'annual', credits: 9500, price: 708 },
  { key: 'professional-plan-2x-annual', name: 'Professional 2x (Annual)', interval: 'annual', credits: 19000, price: 1392 },
  { key: 'enterprise-org-annual', name: 'Enterprise Organization (Annual)', interval: 'year', credits: 240000, price: 6000 },
];

function open(extra, interval = 'month') {
  const w = mount('plans');
  const tabs = ['month', 'year'].map((v) => ({ getAttribute: () => v }));
  w.node('stage').querySelectorAll = (sel) => (sel === '[data-interval]' ? tabs : []);
  w.deliver({ widget: 'plans', reason: 'requested', balance: 5, plans: PLANS, credit_packs: [], ...extra });
  if (interval === 'year') tabs[1].onclick();
  return w;
}
// The text and the button of one plan on the open tab.
function plan(w, name) {
  const html = w.html('stage').split(/<div class="k-plan(?: current)?">/).find((h) => h.includes('k-plan-name">' + name + '<')) || '';
  assert.ok(html, name + ' is not on this tab');
  return html.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

test('F049: a personal annual plan says its credits come every month', () => {
  const w = open({}, 'year');
  assert.match(plan(w, 'Professional (Annual)'), /9,500 credits \/ month/);
  assert.match(plan(w, 'Professional (Annual)'), /\$708 \/ year/, 'the price stays per year');
  assert.match(plan(w, 'Enterprise Organization (Annual)'), /240,000 credits \/ year/, 'the organization plan grants the year at once');
  assert.match(plan(open({}), 'Professional'), /9,500 credits \/ month/);
});

test('F068: plans that cannot be loaded say so and keep the way to the pricing page', () => {
  const w = mount('plans');
  w.input('show_plans', {});
  assert.match(w.html('stage'), /k-skel/);
  w.window.__onResult({ content: [{ type: 'text', text: 'Something broke' }], isError: true });
  assert.doesNotMatch(w.html('stage'), /k-skel/, 'the card is still a grey box');
  assert.match(w.html('stage'), /Plans could not be loaded\./);
  assert.match(w.html('actions'), /btn-pricing/);
  w.click('btn-pricing');
  assert.deepEqual(w.links, ['https://app.kolbo.ai/pricing?upgrade_entry=mcp_plans_card']);
  // A refused generation arrives as an error WITH a plans payload: that is the card, not a failure.
  const refusal = mount('plans');
  refusal.window.__onResult({ isError: true, content: [], structuredContent: { widget: 'plans', reason: 'insufficient_credits', plans: PLANS } });
  assert.match(refusal.html('stage'), /Professional/);
});

test('F067: the balance and the shortfall are readable numbers', () => {
  const chip = (balance) => { const n = open({ balance }).node('balance-chip'); return n.style.display === '' ? n.innerHTML.replace(/<.*>/, '').trim() : null; };
  assert.equal(chip(1.1 + 2.2), '3.3 credits left');
  assert.equal(chip(123456), '123,456 credits left');
  assert.equal(chip(0), '0 credits left');
  assert.equal(chip('soon'), null, 'a balance that is not a number stays hidden');
  const notice = (extra) => open({ reason: 'insufficient_credits', ...extra }).html('notice').replace(/<.*>/, '').trim();
  assert.equal(notice({ shortfall: 1234.2 }), 'That generation needs 1,235 more credits.');
  assert.equal(notice({ shortfall: 0.4 }), 'That generation needs 1 more credit.');
  assert.equal(notice({ balance: 0.7, required: 3.7 }), 'That generation needs 3 more credits.');
  assert.equal(notice({}), 'That generation needs more credits than you have left.');
});

test('F069: "Upgrade" is offered only on bigger plans', () => {
  const button = (w, name) => (plan(w, name).match(/Upgrade|Switch to annual|View plan/) || [null])[0];
  const pro = { current_plan: { key: 'professional-plan', name: 'Professional' } };
  const month = open(pro);
  assert.equal(button(month, 'Free'), null, 'a paying user is sold the free plan');
  assert.equal(button(month, 'Lite'), 'View plan', 'a smaller plan is called an upgrade');
  assert.match(plan(month, 'Professional'), /Current plan/);
  assert.equal(button(month, 'Professional'), null);
  assert.equal(button(month, 'Professional 2x'), 'Upgrade');
  const year = open(pro, 'year');
  assert.equal(button(year, 'Lite (Annual)'), 'View plan');
  assert.equal(button(year, 'Professional (Annual)'), 'Switch to annual');
  assert.equal(button(year, 'Professional 2x (Annual)'), 'Upgrade');
  // The other way round, moving to monthly is no upgrade; the year of the organization plan counts per month.
  const annual = { current_plan: { key: 'professional-plan-2x-annual', name: 'Professional 2x (Annual)' } };
  assert.equal(button(open(annual), 'Professional 2x'), 'View plan');
  assert.equal(button(open({ current_plan: { key: 'enterprise-org-annual', name: 'Enterprise Organization (Annual)' } }), 'Enterprise Organization (Monthly)'), 'View plan');
  // A free user upgrades to anything, and a plan that is not on the list (retired) changes nothing.
  assert.equal(button(open({ current_plan: { key: 'free-plan', name: 'Free' } }), 'Lite'), 'Upgrade');
  assert.equal(button(open({ current_plan: { key: 'old-plan', name: 'Old' } }), 'Lite'), 'Upgrade');
  assert.equal(button(open({ current_plan: null }), 'Lite'), 'Upgrade');
});

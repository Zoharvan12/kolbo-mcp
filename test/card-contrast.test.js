'use strict';
// Text on a card must be readable (4.5:1) in both themes, on the chat colours the apps
// really paint behind it. Colours are composited layer by layer, as the browser does.
const test = require('node:test');
const assert = require('node:assert/strict');
const { KOLBO_CSS } = require('../src/apps/theme');
const { uploadWidgetHtml } = require('../src/apps/widgets/upload');
const { listWidgetHtml } = require('../src/apps/widgets/list');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');
const { reviewWidgetHtml } = require('../src/apps/widgets/review');
const { catalogWidgetHtml } = require('../src/apps/widgets/catalog');

const HOSTS = { dark: ['#262624', '#212121', '#0f0f11'], light: ['#ffffff', '#faf9f5', '#f0eee6'] };
const block = (selector, css = KOLBO_CSS) => css.split('\n' + selector + ' {').slice(1).map((s) => s.split('}')[0]).join(';');
const tokens = (css) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const root = tokens(block(':root'));
const THEMES = { dark: root, light: { ...root, ...tokens(block('[data-theme="light"]')) } };

function rgba(value, theme) {
  const name = /^var\((--[\w-]+)\)$/.exec(value.trim());
  if (name) { assert.ok(theme[name[1]], name[1] + ' is not a token'); return rgba(theme[name[1]], theme); }
  if (value[0] === '#') return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).concat(1);
  const n = value.match(/[\d.]+/g).map(Number);
  return n.length > 3 ? n : [...n, 1];
}
const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
const light = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
// The worst ratio of one text colour on one stack of surfaces, over every host colour.
function ratio(themeName, color, layers) {
  const theme = THEMES[themeName];
  return Math.min(...HOSTS[themeName].map((host) => {
    const bg = ['var(--card)', ...layers].reduce((b, l) => over(rgba(l, theme), b), rgba(host, theme));
    const [x, y] = [light(over(rgba(color, theme), bg)), light(bg)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }));
}
function readable(what, color, layers = []) {
  for (const theme of ['light', 'dark']) {
    const r = ratio(theme, color, layers);
    assert.ok(r >= 4.5, `${what} in the ${theme} theme is ${r.toFixed(2)}:1`);
  }
}
const colorOf = (selector, css) => { const m = [...block(selector, css).matchAll(/(?:^|[\s;])color:\s*([^;]+)/g)].pop(); assert.ok(m, selector + ' has no color'); return m[1].trim(); };

test('error and success messages are readable in both themes', () => {
  readable('.k-error', colorOf('.k-error'), ['rgba(239, 68, 68, 0.08)']);
  const uploaded = /<span style="color:([^"]+)">' \+ ICONS\.check \+ ' uploaded/.exec(uploadWidgetHtml());
  readable('"uploaded"', uploaded[1], ['var(--panel)']);
  readable('"uploaded" under the mouse', uploaded[1], ['var(--surface-2)']);
  for (const html of [listWidgetHtml(), mediaGridWidgetHtml()]) readable('"Could not load more"', /color:([^"]+)">Could not load more/.exec(html)[1]);
  readable('a refused note', colorOf('.rv-msg.err', reviewWidgetHtml()));
});

test('small grey text is readable in both themes', () => {
  const review = reviewWidgetHtml();
  readable('Copy and Expand', colorOf('.k-text-btn'));
  readable('a caption', colorOf('.k-caption'));
  readable('an empty card', colorOf('.k-empty'));
  readable('the cost', colorOf('.k-footer'));
  readable('the page number', colorOf('.k-pager-label'));
  readable('a price note', colorOf('.k-plan-note'), ['var(--surface)']);
  readable('the old price', colorOf('.k-plan-was'), ['var(--surface)']);
  readable('the pack heading', colorOf('.k-pack-head'));
  readable('Current plan', colorOf('.k-plan-badge.current'), ['var(--surface)', 'var(--surface-2)']);
  // The line under a name sits on the row, which gets lighter under the mouse.
  for (const row of ['var(--panel)', 'var(--surface-2)']) {
    readable('the line under a name', colorOf('.k-audio-sub'), [row]);
    readable('the date on a list row', /font-size:10\.5px;color:([^"]+)"/.exec(listWidgetHtml())[1], [row]);
  }
  readable('the group name in the catalog', /text-transform:uppercase;color:([^;"]+)/.exec(catalogWidgetHtml())[1]);
  readable('the player times', colorOf('.rv-time', review));
  for (const sel of ['.rv-extra', '.rv-nf button', '.rv-res']) readable(sel, colorOf(sel, review), ['var(--surface)']);
  readable('No notes yet', colorOf('.rv-empty', review));
  readable('the hint in an empty text field', colorOf('::placeholder'), ['var(--surface-2)']);
});

test('blue and red words are readable in both themes', () => {
  const review = reviewWidgetHtml();
  readable('the Failed label', colorOf('.k-gen #phase-chip[data-bad="1"]'), ['var(--surface-2)']);
  readable('the Generating label', colorOf('.k-gen #phase-chip'), ['var(--surface-2)']);
  readable('a chosen tab', colorOf('.k-chip.brand'), ['var(--brand-soft)']);
  readable('a mention', colorOf('.k-mention'), ['var(--brand-soft)']);
  readable('a plan badge', colorOf('.k-plan-badge'), ['var(--surface)', 'var(--brand-soft)']);
  readable('a time code on a note', colorOf('.rv-tc', review), ['var(--surface)', 'var(--brand-soft)']);
  readable('the time code beside the text field', colorOf('.rv-tc', review), ['var(--surface-2)', 'var(--brand-soft)']);
  readable('a chosen filter', colorOf('.rv-ghost.on', review));
  // A mention in the prompt is also drawn on the dark canvas, whatever the theme.
  assert.match(KOLBO_CSS, /:is\(#chips, #prompt, \.k-text-tools\) \{[^}]*--brand-text: #93c5fd/);
});

test('the error on the dark generation canvas stays light in both themes', () => {
  const canvas = KOLBO_CSS.slice(KOLBO_CSS.lastIndexOf('.k-gen #stage > .k-error {')).split('}')[0];
  assert.match(canvas, /#17171a;[\s\S]*color: #ff9c9c/);
});

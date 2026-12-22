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

test('the error on the dark generation canvas stays light in both themes', () => {
  const canvas = KOLBO_CSS.slice(KOLBO_CSS.lastIndexOf('.k-gen #stage > .k-error {')).split('}')[0];
  assert.match(canvas, /#17171a;[\s\S]*color: #ff9c9c/);
});

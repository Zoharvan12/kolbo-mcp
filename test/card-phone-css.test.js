'use strict';
// Rules that only show on a phone. Layout itself was measured in Chrome at 375 px.
const test = require('node:test');
const assert = require('node:assert/strict');
const { KOLBO_CSS } = require('../src/apps/theme');

const css = KOLBO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
// Declarations of every rule whose selector list names this selector, in the given media query (or none).
function rule(selector, media) {
  const scope = media ? css.split('@media ' + media + ' {').slice(1).map((s) => s.split('\n}')[0]).join('\n') : css.replace(/@media[^{]*\{(.*\}[ \t]*\}|[\s\S]*?\n\})/g, '');
  const out = {};
  for (const [, list, body] of scope.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!list.split(',').some((s) => s.trim() === selector)) continue;
    for (const d of body.split(';')) { const i = d.indexOf(':'); if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim(); }
  }
  return out;
}

test('F015: a row of many thumbnails wraps instead of leaving the screen', () => {
  assert.equal(rule('.k-thumbs')['flex-wrap'], 'wrap');
});

test('F023: a long model or voice name stays inside the card and can be read to its end', () => {
  const chip = rule('.k-gen #chips > .k-chip');
  assert.equal(chip['max-width'], '100%');
  assert.equal(chip['white-space'], 'normal');
  assert.equal(chip['overflow-wrap'], 'anywhere');
  assert.equal(rule('.k-gen #chips > .k-chip > img').flex, 'none', 'the icon must not be squeezed by the name');
});

test('F024: on touch screens the small buttons answer a tap on a 44 px high spot', () => {
  const coarse = (s) => rule(s, '(pointer: coarse)');
  // [selector, height, width, free space to the next target sideways, border]
  for (const [selector, h, w, gap, border = 0] of [['.k-dl', 30, 30, Infinity, 1], ['.k-pbtn', 34, 34, 10], ['.k-vmute', 26, 26, 8], ['.k-vexp', 26, 26, 8],
    ['.k-tile-act', 30, 30, 4, 1], ['.k-text-btn', 32, 40, 2], ['.k-peek-btn', 32, 32, 8, 1], ['.k-pager-btn', 34, 34, 7, 1]]) {
    const spot = coarse(selector + '::before');
    assert.equal(spot.position, 'absolute', selector + ' has no larger spot');
    assert.equal(spot.content, "''");
    const [y, x = y] = (spot.inset || '').split(' ').map((v) => -parseFloat(v) - border);
    assert.ok(h + 2 * y >= 44, `${selector} is ${h + 2 * y} px high`);
    assert.ok(2 * x <= gap, `${selector} spots overlap`);
    assert.ok(w + 2 * x >= 34, `${selector} is ${w + 2 * x} px wide`);
    const place = { ...rule(selector), ...coarse(selector) }.position;
    assert.ok(place === 'relative' || place === 'absolute', selector + ' does not hold its spot');
  }
});

test('F024: on a small tile the control bar does not cover half of the play button', () => {
  assert.equal(rule('.k-vplay')['z-index'], '1');
  assert.equal(rule('.k-vbar')['z-index'], undefined);
});

test('F163: the shimmer moves a layer instead of repainting, and rests when motion is unwanted', () => {
  for (const [, name, body] of css.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?\})\s*\}/g)) assert.doesNotMatch(body, /background-position/, name + ' repaints every frame');
  assert.match(css, /@keyframes k-sweep \{[^}]*transform/);
  for (const s of ['.k-skel::after', '.k-spin']) assert.equal(rule(s, '(prefers-reduced-motion: reduce)').animation, 'none');
  assert.equal(rule('.k-skel::after')['pointer-events'], 'none');
  assert.deepEqual([rule('.k-skel.done::after').animation, rule('.k-skel.done::after').background], ['none', 'none']);
});

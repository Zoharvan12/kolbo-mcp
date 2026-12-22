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

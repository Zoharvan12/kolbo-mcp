'use strict';
// Copy and Expand lie on the prompt's own line. Layout was measured in Chrome at 320, 375 and 800 px with
// a Hebrew and an English prompt: Copy and Collapse, the widest pair, draw 143 px from the edge of the prompt.
const test = require('node:test');
const assert = require('node:assert/strict');
const { KOLBO_CSS } = require('../src/apps/theme');

const css = KOLBO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (selector) => {
  const at = css.indexOf('\n' + selector + ' {');
  assert.ok(at >= 0, 'no rule for ' + selector);
  return Object.fromEntries(css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at)).split(';').filter((d) => d.includes(':')).map((d) => d.split(':').map((s) => s.trim())));
};
const DRAWN = 143;

test('the prompt leaves room for its buttons on the side where its lines end', () => {
  assert.ok(parseFloat(rule('#prompt')['padding-right']) >= DRAWN + 4, 'an English line runs into Copy');
  const rtl = rule('#prompt:dir(rtl)');
  assert.ok(parseFloat(rtl['padding-left']) >= DRAWN + 4, 'a Hebrew line runs into Expand');
  assert.equal(parseFloat(rtl['padding-right']), 0, 'a Hebrew line starts at the edge of the card');
  assert.equal(rule('#prompt:dir(rtl) + .k-text-tools')['justify-content'], 'flex-start', 'the buttons must stand where the room is');
});

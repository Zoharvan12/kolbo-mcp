'use strict';
// The reason of a failed tile lies between the badge and the label, and a tile that is too low for it grows.
// Layout was measured in Chrome at 320, 375, 600 and 800 px with one to twelve lines.
const test = require('node:test');
const assert = require('node:assert/strict');
const { KOLBO_CSS } = require('../src/apps/theme');

const css = KOLBO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (selector) => {
  const at = css.indexOf('\n' + selector + ' {');
  assert.ok(at >= 0, 'no rule for ' + selector);
  return Object.fromEntries(css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at)).split(';').filter((d) => d.includes(':')).map((d) => d.split(':').map((s) => s.trim())));
};

test('on a low tile the label does not cover why the clip failed', () => {
  const why = rule('.k-fail-why');
  assert.equal(why.position, undefined, 'out of the flow the reason cannot make its tile grow');
  const tile = rule('.k-gen .k-gen-grid:not(.n1) > .k-skel:has(> .k-fail-why)');
  // A tile with a set shape only grows with its text when its overflow is not hidden.
  assert.deepEqual([tile['min-height'], tile.overflow], ['auto', 'clip']);
  const [top, , bottom] = tile.padding.split(' ').map(parseFloat);
  assert.ok(top >= 40, 'room for the badge');
  assert.ok(bottom >= 34, 'room for the label');
  // The whole reason fits under the largest height of a tile: only the longest ones are cut.
  const lines = Number(why['-webkit-line-clamp']);
  assert.ok(lines >= 12 && top + bottom + lines * parseFloat(why['font-size']) * parseFloat(why['line-height']) <= 300);
});

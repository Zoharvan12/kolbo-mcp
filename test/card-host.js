'use strict';
// Runs one card's real script against the DOM stub of scripts/check-widget-render.js.
const fs = require('node:fs');
const harness = fs.readFileSync(require.resolve('../scripts/check-widget-render.js'), 'utf8')
  .split('// Out of credits:')[0].replace(/^#!.*\n/, '')
  .replace('return {\n    calls,', 'return {\n    window, calls,')
  .replace('documentElement: { classList: { toggle() {} } }', 'documentElement: stubEl()');
const { mountWidget, blocks, widgetHtml, UI } = new Function('require', harness + '\nreturn { mountWidget, blocks, widgetHtml, UI };')(
  (id) => require(id.startsWith('.') ? require('node:path').join(__dirname, '../scripts', id) : id));

exports.html = (card) => widgetHtml(UI[card]);
exports.mount = (card) => mountWidget(blocks(widgetHtml(UI[card])).slice(1).join('\n'));
exports.flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

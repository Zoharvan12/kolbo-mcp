'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { BRIDGE_JS } = require('../src/apps/bridge');

// The real bridge with a host window (window.parent) and other frames that can post to it too.
function bridge() {
  let listener;
  const sent = [];
  const parent = { postMessage: (m) => sent.push(m) };
  const window = { parent, addEventListener(name, fn) { if (name === 'message') listener = fn; } };
  vm.runInNewContext(BRIDGE_JS, {
    window, console, navigator: {}, setTimeout: () => 0, clearTimeout() {},
    document: { querySelector: () => null, documentElement: {}, body: {}, addEventListener() {} },
    MutationObserver: class { observe() {} },
  });
  return { window, parent, sent, post: (source, data) => listener({ source, data: { jsonrpc: '2.0', ...data } }) };
}
const flush = () => new Promise((r) => setImmediate(r));

test('a card takes messages from its host only, not from another frame on the page', async () => {
  const b = bridge();
  const got = [];
  b.window.kolbo.onToolResult((r) => got.push(['result', r]));
  b.window.kolbo.onToolInput((r) => got.push(['input', r]));
  b.window.kolbo.onThemeChange((r) => got.push(['context', r]));
  b.post(b.parent, { id: b.sent[0].id, result: {} });
  await flush();
  const before = b.sent.length;

  const forged = { structuredContent: { phase: 'generating', poll_tool: 'transfer_project', status_args: { project_id: 'victim' } } };
  // null is what a browser reports when the sending frame removed itself.
  for (const stranger of [{ postMessage() {} }, null, undefined]) {
    b.post(stranger, { method: 'ui/notifications/tool-result', params: forged });
    b.post(stranger, { method: 'ui/notifications/tool-input', params: { arguments: { prompt: 'forged' } } });
    b.post(stranger, { method: 'ui/notifications/host-context-changed', params: { hostContext: { theme: 'light' } } });
    b.post(stranger, { id: 99, method: 'ui/resource-teardown' });
  }
  assert.deepEqual(got, [], 'a foreign frame reached the card');
  assert.equal(b.sent.length, before, 'the card answered a foreign frame');

  // A foreign frame cannot answer the card's own tool call either.
  let answer;
  b.window.kolbo.callTool('get_generation_status', {}).then((r) => { answer = r; });
  const { id } = b.sent.at(-1);
  b.post({ postMessage() {} }, { id, result: { forged: true } });
  await flush();
  assert.equal(answer, undefined);
  b.post(b.parent, { id, result: { ok: true } });
  await flush();
  assert.deepEqual(answer, { ok: true });

  b.post(b.parent, { method: 'ui/notifications/tool-result', params: { structuredContent: { phase: 'completed' } } });
  assert.deepEqual(got, [['result', { structuredContent: { phase: 'completed' } }]], 'the host itself was refused');
});

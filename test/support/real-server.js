'use strict';
// The real server and real HTTP client over a fake fetch. Not a test file.
//   const { call, calls } = realServer(t, { 'POST /v1/chat': (body, n) => ({ status: 200, body: {...} }) }, { apps: true });
// A route is a JSON body, or a function (body, nthCall) returning { status, body, raw } or a JSON body, or throwing.
const { createServer } = require('../../src');

const json = (result) => JSON.parse(result.content[0].text);

function realServer(t, routes, opts = {}) {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api/, '');
    const call = { method: init.method, path, query: Object.fromEntries(u.searchParams), body: init.body && JSON.parse(init.body), signal: init.signal };
    calls.push(call);
    const key = `${call.method} ${path}`;
    if (!(key in routes)) throw new Error(`no fake route for ${key}`);
    const nth = calls.filter((c) => c.method === call.method && c.path === path).length;
    let out = typeof routes[key] === 'function' ? await routes[key](call.body, nth, call) : routes[key];
    if (!out || !('body' in out || 'raw' in out)) out = { body: out };
    const status = out.status || 200;
    return {
      ok: status < 300, status, statusText: '', headers: { get: () => null },
      json: async () => (out.raw !== undefined ? JSON.parse(out.raw) : JSON.parse(JSON.stringify(out.body))),
    };
  });
  const server = createServer({ apiKey: 'test-key', apiBase: 'https://example.test/api', ...opts });
  t.after(() => server.close());
  return {
    calls,
    tool: (name) => server._registeredTools[name],
    call: (name, args = {}, extra = {}) => server._registeredTools[name].handler(args, extra),
  };
}

// Runs a call on a fake clock and says how many seconds the host would have waited for it.
async function onFakeClock(t, start, limitSeconds = 900) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let settled = false;
  const pending = start().finally(() => { settled = true; });
  pending.catch(() => {});
  let seconds = 0;
  while (!settled && seconds < limitSeconds) {
    for (let i = 0; i < 20 && !settled; i++) await new Promise(setImmediate);
    if (settled) break;
    t.mock.timers.tick(1000);
    seconds += 1;
  }
  t.mock.timers.reset();
  return { seconds, result: settled ? await pending : null };
}

module.exports = { realServer, onFakeClock, json };

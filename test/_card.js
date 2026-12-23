'use strict';
// Runs the REAL generation card script against the REAL tool handlers, with a fake
// API behind them and a virtual clock, so a test can follow one card through its life.
const { widgetHtml, UI } = require('../src/apps');
const { registerGenerateTools } = require('../src/tools/generate');

const SCRIPT = widgetHtml(UI.generation).split('<script>').slice(2).map((s) => s.split('</script>')[0]).join('\n');
const wire = (v) => JSON.parse(JSON.stringify(v)); // what survives the trip to the host
let pending = 0; // tool calls a card has made and not been answered yet
const flush = async () => { for (let i = 0; i < 40 || (pending && i < 2000); i++) await new Promise((r) => setImmediate(r)); };

// api: { 'GET /v1/x': body | (path, body, nth) => body }, matched exactly, then by /regex/.
function fakeApi(api) {
  const calls = [];
  const answer = async (method, path, body) => {
    const key = `${method} ${path.split('?')[0]}`;
    calls.push({ key, body });
    const hit = api[key] !== undefined ? key : Object.keys(api).find((k) => k[0] === '/' && new RegExp(k.slice(1, -1)).test(key));
    if (hit === undefined) return {};
    const route = api[hit];
    const out = typeof route === 'function' ? route(path, body, calls.filter((c) => c.key === key).length) : route;
    if (out instanceof Error) throw out;
    return wire(out);
  };
  return { calls, get: (p) => answer('GET', p), post: (p, b) => answer('POST', p, b) };
}
const httpError = (status, message) => Object.assign(new Error(message), { name: 'KolboApiError', status });

function tools(client, options = { apps: true }) {
  const handlers = {};
  registerGenerateTools({ tool(name, ...args) { handlers[name] = args.at(-1); } }, client, options);
  return async (name, args) => {
    try { return wire(await handlers[name](args)); }
    catch (err) { return { isError: true, content: [{ type: 'text', text: err.message }] }; }
  };
}

function node(cells) {
  const n = {
    innerHTML: '', textContent: '', title: '', value: '', disabled: false, style: { setProperty() {} }, attrs: {}, on: {}, played: 0,
    scrollHeight: 0, clientHeight: 0, scrollWidth: 0, clientWidth: 0, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute: (k) => (k in n.attrs ? n.attrs[k] : null), removeAttribute(k) { delete n.attrs[k]; },
    addEventListener(t, f) { (n.on[t] = n.on[t] || []).push(f); }, removeEventListener() {},
    focus() {}, pause() {}, load() {}, play() { n.played++; return Promise.resolve(); },
    querySelector: (sel) => (cells && /^\[data-cell=/.test(sel) ? (cells[sel] = cells[sel] || node()) : null),
    querySelectorAll: () => [], appendChild: (c) => c, parentNode: { insertBefore: (c) => c, removeChild: (c) => c, querySelector: () => null }, nextSibling: null,
  };
  return n;
}

/** One card. `call(name, args)` answers its tool calls; `storage` is the origin's localStorage across reopens. */
function mount({ call = async () => ({}), storage = new Map() } = {}) {
  const ids = {}, cells = {}, timers = [], observers = [];
  const log = { calls: [], messages: [], contexts: [], links: [] };
  let now = 1e12, onResult, onInput, seq = 0;
  const document = {
    documentElement: node(), body: node(), head: node(), createElement: () => node(), addEventListener() {},
    getElementById: (id) => ids[id] || (ids[id] = Object.assign(node(id === 'stage' ? cells : undefined), { id })), querySelector: () => node(), querySelectorAll: () => [],
  };
  const localStorage = {
    get length() { return storage.size; }, key: (i) => [...storage.keys()][i] ?? null,
    getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k),
  };
  class MutationObserver { constructor(cb) { this.cb = cb; } observe(target) { observers.push({ cb: this.cb, target }); } disconnect() {} }
  const window = {
    MutationObserver, localStorage,
    kolbo: {
      ready: (f) => f(null), onToolResult(f) { onResult = f; }, onToolInput(f) { onInput = f; }, onThemeChange() {}, notifySize() {},
      callTool: (name, args) => { log.calls.push({ at: now, name, args }); pending++; return Promise.resolve(call(name, args)).then(wire).finally(() => { pending--; }); },
      sendMessage: (t) => log.messages.push(t), updateModelContext: (t) => log.contexts.push(t), openLink: (u) => log.links.push(u),
      insertText: () => Promise.resolve(), copyText: () => Promise.resolve(), requestDisplayMode: () => Promise.resolve({}),
    },
  };
  const FakeDate = class extends Date { static now() { return now; } };
  new Function('window', 'document', 'setTimeout', 'clearTimeout', 'Date', 'MutationObserver', 'localStorage', SCRIPT)(window, document,
    (fn, ms) => { timers.push({ id: ++seq, fn, at: now + (ms || 0) }); return seq; },
    (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    FakeDate, MutationObserver, localStorage);
  return Object.assign(log, {
    storage, cells,
    el: document.getElementById,
    async input(name, args) { onInput(args, { name }); await flush(); },
    async deliver(result) { onResult(wire(result)); await flush(); },
    /** Let virtual time pass, firing timers in order. */
    async pass(ms) {
      const end = now + ms;
      for (;;) {
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!next) break;
        timers.splice(timers.indexOf(next), 1);
        now = Math.max(now, next.at);
        next.fn();
        await flush();
      }
      now = end;
    },
    click(id) { document.getElementById(id).onclick({ preventDefault() {}, stopPropagation() {} }); return flush(); },
    /** A video the browser could not decode: html.js guardPlayback sets this attribute. */
    async unplayable(target) { target.setAttribute('data-unplayable', '1'); observers.filter((o) => o.target === target).forEach((o) => o.cb([])); await flush(); },
    html: (id) => ids[id].innerHTML,
    chip: () => (ids['phase-chip'].style.display === 'none' ? '' : ids['phase-chip'].innerHTML.replace(/<[^>]+>/g, '')),
    text: (id) => document.getElementById(id).innerHTML.replace(/<\/?bdi>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
  });
}

module.exports = { mount, tools, fakeApi, httpError, wire, flush };

'use strict';
/**
 * Runs one card's real scripts against a small DOM: enough to render, query by id, class or
 * attribute, and click. No browser, no network, a clock the test moves by hand.
 *
 *   const card = mountCard(listWidgetHtml(), { insertText: () => Promise.reject(new Error('no')) });
 *   card.deliver({ structuredContent: {...} });
 *   card.click(card.$('[data-use]'));
 *   await card.advance(2000);
 */
const vm = require('node:vm');

const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'path', 'circle', 'rect']);
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[n]));

class Node {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {}; this.children = []; this.parentNode = null; this.style = {}; this.listeners = {};
    this.raw = ''; this.ownText = '';
    const node = this;
    this.classList = {
      list: () => (node.attrs.class || '').split(/\s+/).filter(Boolean),
      contains(c) { return this.list().includes(c); },
      add(...c) { node.attrs.class = [...new Set([...this.list(), ...c])].join(' '); },
      remove(...c) { node.attrs.class = this.list().filter((x) => !c.includes(x)).join(' '); },
      toggle(c, on = !this.contains(c)) { this[on ? 'add' : 'remove'](c); },
    };
  }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = v; }
  get className() { return this.attrs.class || ''; }
  set className(v) { this.attrs.class = v; }
  get disabled() { return 'disabled' in this.attrs; }
  set disabled(v) { if (v) this.attrs.disabled = ''; else delete this.attrs.disabled; }
  get value() { return this._value !== undefined ? this._value : this.textContent; }
  set value(v) { this._value = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  get innerHTML() { return this.raw; }
  set innerHTML(html) { this.raw = String(html); this.ownText = ''; this.children = []; parseInto(this, this.raw); }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this.raw = this.ownText = String(v); }
  get firstChild() { return this.children[0] || null; }
  get nextSibling() { const all = this.parentNode ? this.parentNode.children : []; return all[all.indexOf(this) + 1] || null; }
  appendChild(n) { return this.insertBefore(n, null); }
  insertBefore(n, ref) {
    if (n.parentNode) n.parentNode.removeChild(n);
    this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, n);
    n.parentNode = this;
    return n;
  }
  removeChild(n) { this.children = this.children.filter((c) => c !== n); n.parentNode = null; return n; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  matches(sel) { return sel.split(',').some((s) => matchOne(this, s.trim())); }
  closest(sel) { let n = this; while (n && !(n.matches && n.matches(sel))) n = n.parentNode; return n || null; }
  querySelectorAll(sel) { return this.children.flatMap((c) => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  getBoundingClientRect() { return { top: 0, left: 0, bottom: 100, width: 100, height: 100 }; }
  focus() {} select() {} pause() {} play() { return Promise.resolve(); } scrollIntoView() {}
}

function matchOne(node, sel) {
  const parts = sel.match(/^[a-z]+|#[\w-]+|\.[\w-]+|\[[^\]]+\]/gi) || [];
  return parts.length > 0 && parts.every((p) => {
    if (p[0] === '#') return node.id === p.slice(1);
    if (p[0] === '.') return node.classList.contains(p.slice(1));
    if (p[0] === '[') { const [k, v] = p.slice(1, -1).split('='); return k in node.attrs && (v === undefined || node.attrs[k] === v.replace(/"/g, '')); }
    return node.tagName === p.toUpperCase();
  });
}

function parseInto(root, html) {
  let at = root;
  for (const m of html.matchAll(/<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/gi)) {
    if (m[4]) { const t = new Node('#text'); t.ownText = decode(m[4]); t.parentNode = at; at.children.push(t); continue; }
    if (m[1]) { let n = at; while (n !== root && n.tagName !== m[1].toUpperCase()) n = n.parentNode; if (n !== root) { n.raw = html.slice(n.start, m.index); at = n.parentNode; } continue; }
    const node = new Node(m[2]);
    node.start = m.index + m[0].length;
    for (const a of m[3].matchAll(/([\w-]+)(?:\s*=\s*"([^"]*)")?/g)) node.attrs[a[1]] = decode(a[2] || '');
    if (node.attrs.style) for (const rule of node.attrs.style.split(';')) { const [k, v] = rule.split(':'); if (v) node.style[k.trim()] = v.trim(); }
    node.parentNode = at; at.children.push(node);
    if (!VOID.has(m[2].toLowerCase()) && !/\/\s*$/.test(m[3])) at = node;
  }
}

/** Options: callTool / insertText / sendMessage, each (args) => Promise. The defaults accept everything. */
function mountCard(html, host = {}) {
  const body = new Node('body');
  body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script>'));
  const docListeners = {};
  const document = {
    body, head: new Node('head'), documentElement: new Node('html'),
    getElementById: (id) => body.querySelector('#' + id),
    querySelector: (s) => body.querySelector(s),
    querySelectorAll: (s) => body.querySelectorAll(s),
    createElement: (t) => new Node(t),
    addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f); },
    execCommand: () => false,
  };
  const sent = [];
  const results = [], ready = [];
  const ask = (method, fallback) => (...args) => { sent.push({ method, args }); return (host[method] || fallback)(...args); };
  const ok = () => Promise.resolve({});
  let now = 0; let timers = [];
  const window = { kolbo: {
    ready: (f) => ready.push(f), onToolResult: (f) => results.push(f), onToolInput() {}, onThemeChange() {},
    callTool: ask('callTool', () => Promise.resolve({ isError: true, content: [] })),
    insertText: ask('insertText', ok), sendMessage: ask('sendMessage', ok), openLink: ask('openLink', ok),
    copyText: ask('copyText', ok), updateModelContext: ok, notifySize() {},
    requestDisplayMode: () => Promise.resolve({ mode: 'inline' }),
  } };
  const context = vm.createContext({
    window, document, console, URL, navigator: {}, getComputedStyle: () => ({ position: 'static' }),
    setTimeout(fn, ms = 0) { const t = { fn, due: now + ms }; timers.push(t); return t; },
    clearTimeout(t) { timers = timers.filter((x) => x !== t); },
  });
  const scripts = html.split('<script>').slice(2).map((s) => s.split('</script>')[0]); // [0] is the host bridge
  scripts.forEach((s) => vm.runInContext(s, context));
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const card = {
    context, document, sent,
    $: (sel) => body.querySelector(sel),
    $$: (sel) => body.querySelectorAll(sel),
    text: (sel = '.k-card') => body.querySelector(sel).textContent,
    names: () => body.querySelectorAll('.k-tile-t, .k-audio-title').map((n) => n.textContent),
    did: (method) => sent.filter((s) => s.method === method).map((s) => s.args[0]),
    collapsed: () => body.querySelector('.k-card').style.display === 'none',
    deliver: (result) => results.forEach((f) => f(result)),
    handshake: (ctx) => ready.forEach((f) => f(ctx)),
    /** A click as the browser does it: document listeners first, then the node and its parents. */
    click(node) {
      if (!node || node.disabled) return false;
      let stopped = false;
      const e = { target: node, type: 'click', stopPropagation() { stopped = true; }, preventDefault() {} };
      (docListeners.click || []).forEach((f) => f(e));
      for (let n = node; n && !stopped; n = n.parentNode) {
        if (n.onclick) n.onclick(e);
        (n.listeners.click || []).forEach((f) => f(e));
      }
      return true;
    },
    settle,
    async advance(ms) {
      now += ms; await settle();
      for (let due; (due = timers.filter((t) => t.due <= now)).length;) {
        timers = timers.filter((t) => t.due > now);
        due.forEach((t) => t.fn()); await settle();
      }
    },
  };
  return card;
}

module.exports = { mountCard };

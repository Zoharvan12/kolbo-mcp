'use strict';
// Runs one card's own script against a small DOM, with a hand-driven clock and hand-driven uploads.
// Only what the upload cards use is modelled; layout and real host behaviour need a browser.
const VOID = /^(input|img|br|hr|meta|link)$/;
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);
const flush = () => new Promise((resolve) => setImmediate(resolve));

function matches(node, selector) {
  const [, tag, rest] = /^([a-z0-9]*)(.*)$/i.exec(selector);
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  return (rest.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []).every((part) => {
    if (part[0] === '#') return node.getAttribute('id') === part.slice(1);
    if (part[0] === '.') return node.className.split(/\s+/).includes(part.slice(1));
    const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
    return node.getAttribute(name) !== null && (value === undefined || node.getAttribute(name) === value);
  });
}

class El {
  constructor(tag) {
    Object.assign(this, { tagName: tag.toUpperCase(), attrs: {}, children: [], parentNode: null, style: {}, on: {}, value: '', files: [], disabled: false });
  }
  get className() { return this.attrs.class || ''; }
  set className(v) { this.attrs.class = v; }
  get id() { return this.attrs.id || ''; }
  get classList() {
    const set = () => new Set(this.className.split(/\s+/).filter(Boolean));
    const put = (s) => { this.className = [...s].join(' '); };
    return {
      add: (c) => put(set().add(c)), remove: (c) => { const s = set(); s.delete(c); put(s); }, contains: (c) => set().has(c),
      toggle: (c, on) => { const s = set(); if (on === undefined ? !s.has(c) : on) s.add(c); else s.delete(c); put(s); },
    };
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'disabled') this.disabled = true; }
  removeAttribute(k) { delete this.attrs[k]; if (k === 'disabled') this.disabled = false; }
  addEventListener(type, fn) { (this.on[type] = this.on[type] || []).push(fn); }
  removeEventListener() {}
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  getBoundingClientRect() { return { left: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
  focus() {}
  click() { if (!this.disabled && this.onclick) return this.onclick({ preventDefault() {}, stopPropagation() {}, target: this }); }
  all() { return this.children.flatMap((c) => (c instanceof El ? [c, ...c.all()] : [])); }
  querySelectorAll(selector) { const list = selector.split(',').map((s) => s.trim()); return this.all().filter((n) => list.some((s) => matches(n, s))); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  get textContent() { return this.children.map((c) => (c instanceof El ? c.textContent : c)).join(''); }
  set textContent(v) { this.children = [String(v)]; }
  set innerHTML(html) { this.children = []; parse(String(html), this); }
  get innerHTML() { return this.children.map((c) => (c instanceof El ? `<${c.tagName.toLowerCase()}>${c.innerHTML}` : c)).join(''); }
  // What a person can read: hidden parts, styles and icons left out.
  visibleText() {
    if (this.style.display === 'none' || /^(STYLE|SCRIPT|SVG)$/.test(this.tagName) || this.getAttribute('hidden') !== null) return '';
    return this.children.map((c) => (c instanceof El ? c.visibleText() : c)).join(' ').replace(/\s+/g, ' ').trim();
  }
}

function parse(html, root) {
  let at = root;
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:=(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) { at.children.push(decode(m[5])); continue; }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) { for (let n = at; n && n !== root; n = n.parentNode) if (n.tagName === tag.toUpperCase()) { at = n.parentNode; break; } continue; }
    const node = at.appendChild(new El(tag));
    for (const a of m[3].matchAll(/([^\s=]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)) node.setAttribute(a[1], decode(a[2] ?? a[3] ?? ''));
    for (const s of (node.attrs.style || '').matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) node.style[s[1].replace(/-(\w)/g, (_, c) => c.toUpperCase())] = s[2].trim();
    if (!m[4] && !VOID.test(tag)) at = node;
  }
}

/** Mount a card. host overrides window.kolbo methods; fetch answers the card's own requests. */
function mountCard(html, { host = {}, fetch, userAgent = 'Windows' } = {}) {
  const body = new El('body');
  parse(html.split('<body>')[1].split('<script>')[0], body);
  const calls = [], xhrs = [], timers = [];
  let now = Date.UTC(2026, 11, 22), timerId = 0, onResult;
  const later = (every) => (fn, ms = 0) => { timers.push({ id: ++timerId, fn, at: now + ms, every: every ? ms : 0 }); return timerId; };
  const clear = (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); };
  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  class Form { constructor() { this.parts = []; } append(name, value, filename) { this.parts.push({ name, value, filename }); } }
  class Xhr {
    constructor() { this.upload = {}; this.headers = {}; xhrs.push(this); }
    open(method, url) { this.url = url; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    send(form) { this.name = form.parts.find((p) => p.name === 'file').filename; }
    abort() { this.aborted = true; if (this.onabort) this.onabort(); }
    progress(loaded, total) { this.upload.onprogress({ lengthComputable: true, loaded, total }); }
    allSent() { if (this.upload.onload) this.upload.onload({}); }
    reply(status, json) { this.status = status; this.responseText = typeof json === 'string' ? json : JSON.stringify(json); this.onload(); }
    ok() { this.reply(200, { success: true, media: { id: '1', url: 'https://media.kolbo.ai/x/' + this.name } }); }
  }
  const answer = (name) => (...args) => { calls.push({ name, args }); return host[name] ? host[name](...args) : Promise.resolve({}); };
  const kolbo = Object.fromEntries(['callTool', 'sendMessage', 'insertText', 'openLink', 'copyText', 'updateModelContext', 'requestDisplayMode'].map((n) => [n, answer(n)]));
  Object.assign(kolbo, { ready() {}, onToolInput() {}, onThemeChange() {}, notifySize() {}, setFullscreen() {}, hostContext: () => null, onToolResult(fn) { onResult = fn; } });
  const document = {
    body, documentElement: new El('html'), getElementById: (id) => body.querySelector('#' + id),
    querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s), createElement: (t) => new El(t), addEventListener() {},
  };
  const env = {
    window: { kolbo, addEventListener() {} }, document, navigator: { userAgent, platform: 'Win32', maxTouchPoints: 0 }, Date: Clock,
    setTimeout: later(false), setInterval: later(true), clearTimeout: clear, clearInterval: clear, XMLHttpRequest: Xhr, FormData: Form,
    fetch: async (url, init) => { calls.push({ name: 'fetch', args: [url, init] }); return fetch(url, init); },
    URL: Object.assign(class extends URL {}, { createObjectURL: () => 'blob:thumb', revokeObjectURL() {} }),
  };
  const script = html.split('<script>').slice(2).map((s) => s.split('</script>')[0]).join('\n'); // block 1 is the host bridge
  new Function(...Object.keys(env), script)(...Object.values(env));
  const card = {
    calls, xhrs, flush, now: () => now,
    el: (id) => document.getElementById(id), $: (s) => body.querySelector(s), $$: (s) => body.querySelectorAll(s),
    text: (id) => (id ? document.getElementById(id) : body).visibleText(),
    result: (r) => onResult(r),
    names: (name) => calls.filter((c) => c.name === name).map((c) => c.args),
    drop: (files) => document.getElementById('drop').ondrop({ preventDefault() {}, dataTransfer: { files } }),
    async click(selector) { const n = body.querySelector(selector); if (!n) throw new Error('nothing to click at ' + selector + ' in: ' + body.visibleText()); n.click(); await flush(); },
    async tick(ms) {
      const end = now + ms;
      for (;;) {
        await flush();
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = Math.max(now, next.at);
        if (next.every) next.at += next.every; else clear(next.id);
        next.fn();
      }
      now = end;
    },
  };
  return card;
}

const file = (name, size = 1000, type = '') => ({ name, size, type });
module.exports = { mountCard, file, flush };

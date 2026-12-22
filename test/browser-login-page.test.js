'use strict';
// The tab the user looks at must say what really happened to the sign-in.
const test = require('node:test');
const assert = require('node:assert/strict');
const child = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-login-'));
for (const k of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME']) process.env[k] = home;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
child.exec = () => {}; // before auth.js loads: never open a real browser
const { browserLogin } = require('../src/auth');

const realFetch = global.fetch;
/** Starts a sign-in against a fake Kolbo; `visit(query)` is the browser coming back. */
async function start(t, { tokenStatus = 200, exchange } = {}) {
  let redirect, link;
  t.mock.method(process.stderr, 'write', () => true);
  t.mock.method(global, 'fetch', async (url, init) => {
    if (String(url).endsWith('/oauth/register')) { redirect = JSON.parse(init.body).redirect_uris[0]; return { ok: true, json: async () => ({ client_id: 'c' }) }; }
    if (String(url).endsWith('/oauth/token')) { if (exchange) await exchange; return { ok: tokenStatus === 200, status: tokenStatus, json: async () => ({ access_token: 'tok' }) }; }
    return realFetch(url, init);
  });
  const seen = new Promise((resolve) => { link = resolve; });
  const result = browserLogin({ apiBase: 'https://example.test/api', onUrl: link }).then((key) => `OK ${key}`, (e) => `ERROR ${e.message}`);
  const url = await Promise.race([seen, new Promise((_, no) => setTimeout(no, 2000, new Error('onUrl was never called')))]);
  const state = new URL(url).searchParams.get('state');
  const visit = async (query) => {
    const res = await realFetch(redirect.replace('localhost', '127.0.0.1') + query);
    return { status: res.status, html: await res.text() };
  };
  return { result, state, visit };
}
const good = /<title>Connected to Kolbo/, bad = /Not connected to Kolbo/;

test('the tick appears only after the sign-in really finished', async (t) => {
  let release;
  const s = await start(t, { exchange: new Promise((resolve) => { release = resolve; }) });
  let answered = false;
  const page = s.visit(`?code=abc&state=${s.state}`).then((p) => { answered = true; return p; });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(answered, false, 'the page claimed success before the exchange');
  release();
  assert.match((await page).html, good);
  assert.doesNotMatch((await page).html, bad);
  assert.equal(await s.result, 'OK tok');
});

test('a failed exchange and a refused sign-in show the failure page', async (t) => {
  const s = await start(t, { tokenStatus: 400 });
  assert.match((await s.visit(`?code=abc&state=${s.state}`)).html, bad);
  assert.match(await s.result, /ERROR token exchange failed \(400\)/);
  t.mock.restoreAll();
  const d = await start(t);
  assert.match((await d.visit(`?error=access_denied&state=${d.state}`)).html, bad);
  assert.match(await d.result, /ERROR login denied: access_denied/);
});

test('a stray visit to the waiting port neither shows success nor ends the sign-in', async (t) => {
  const s = await start(t);
  for (const query of ['?code=abc&state=junk', '?code=abc', '?error=access_denied']) {
    const page = await s.visit(query);
    assert.equal(page.status, 400);
    assert.doesNotMatch(page.html, /Connected to Kolbo/);
  }
  assert.match((await s.visit(`?code=real&state=${s.state}`)).html, good);
  assert.equal(await s.result, 'OK tok');
});

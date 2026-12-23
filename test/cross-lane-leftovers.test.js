'use strict';
// Small gaps between fixes that lived in different files.
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');
const { mount: mountPlans } = require('./card-host');
const { realServer } = require('./support/real-server');

const media = (name) => 'https://media.kolbo.ai/' + name;
const show = (sc) => {
  const card = mountCard(widgetHtml(UI.generation));
  card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', count: 1, ...sc } });
  return card;
};

test('a finished job without a file (MIDI, chat, transcript) is not drawn as still running', () => {
  const card = show({
    tool: 'get_generation_status', kind: 'status', count: 2,
    items: [{ id: 'm1', state: 'completed', title: 'Notes' }, { id: 'm2', state: 'completed', url: media('a.png') }],
  });
  const [done] = card.$$('.k-skel');
  assert.equal(done.querySelector('.k-spin'), null);
  assert.match(done.textContent || done.innerHTML, /Ready/);
});

test('a stack of more than three Visual DNAs opens the sheet, not the small copy', () => {
  const dnas = [1, 2, 3, 4].map((n) => ({ id: 'd' + n, name: 'DNA ' + n, thumbnail: media('s' + n + '-small.webp'), url: media('s' + n + '.png') }));
  const card = show({ tool: 'generate_image', kind: 'image', urls: [media('a.png')], visual_dnas: dnas });
  assert.equal(card.$$('.k-dna-stack-item')[0].getAttribute('data-peek'), media('s1.png'));
});

test('out of credits: the packs that fix it now come before the plans', () => {
  const plans = [{ key: 'lite-plan', name: 'Lite', interval: 'month', credits: 2500, price: 27 }];
  const packs = [{ key: 'p1', name: 'Small pack', credits: 1000, price: 12 }];
  const packsFirst = (reason) => {
    const w = mountPlans('plans');
    w.deliver({ widget: 'plans', reason, balance: 5, plans, credit_packs: packs });
    const html = w.html('stage');
    return html.indexOf('Small pack') < html.indexOf('>Lite<');
  };
  assert.equal(packsFirst('insufficient_credits'), true);
  assert.equal(packsFirst('requested'), false);
});

test('republishing a page without allow_js leaves its scripts setting alone', async (t) => {
  const { call, calls } = realServer(t, { 'POST /artifact/quick-share': { status: true, data: { shareToken: 's1' } } });
  await call('publish_html_artifact', { title: 'Page', content: '<p>v2</p>', share_token: 's1' });
  await call('publish_html_artifact', { title: 'Page', content: '<p>v3</p>', share_token: 's1', allow_js: false });
  await call('publish_html_artifact', { title: 'Page', content: '<p>v1</p>', allow_js: true });
  assert.deepEqual(calls.map((c) => c.body.allowJs), [undefined, false, true]);
});

test('list_media says which filters a folder listing ignored', async (t) => {
  const item = { id: 'm1', filename: 'a.png', media_type: 'image', url: media('a.png') };
  const { call } = realServer(t, { 'GET /v1/media': { success: true, media: [item], pagination: { page: 1, total_items: 1 } } });
  const mixed = await call('list_media', { folder_id: 'f1', type: 'video', search: 'cat' });
  assert.deepEqual(JSON.parse(mixed.content[0].text).ignored_filters, ['type', 'search']);
  assert.deepEqual(mixed.structuredContent.ignored_filters, ['type', 'search']);
  const plain = await call('list_media', { folder_id: 'f1' });
  assert.equal('ignored_filters' in JSON.parse(plain.content[0].text), false);
});

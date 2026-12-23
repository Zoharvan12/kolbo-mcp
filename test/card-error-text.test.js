'use strict';
// When a call fails, the card says what went wrong, in words: no fixed "could not be loaded"
// over a sign-in problem, no codes, never an endless loader.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { plansWidgetHtml } = require('../src/apps/widgets/plans');
const { creditsWidgetHtml } = require('../src/apps/widgets/credits');
const { listWidgetHtml } = require('../src/apps/widgets/list');
const { fontUploadWidgetHtml } = require('../src/apps/widgets/fontUpload');
const fontCard = require('./helpers/card-dom');

const failed = (text) => ({ isError: true, content: text ? [{ type: 'text', text }] : [] });
const open = (html, result) => { const card = mountCard(html); card.deliver(result); return card; };

for (const [name, html] of [['plans', plansWidgetHtml()], ['credits', creditsWidgetHtml()], ['list', listWidgetHtml()]]) {
  test(`a failed ${name} card gives the reason`, () => {
    const card = open(html, failed('Your Kolbo sign-in expired. Please sign in again. [KOLBO_AUTH_EXPIRED]'));
    assert.match(card.text(name === 'credits' ? '#error' : '#stage'), /(^\s*|Plans could not be loaded\. |Credit balance unavailable\. )Your Kolbo sign-in expired\. Please sign in again\.$/);
    const long = open(html, failed('<b>' + 'x'.repeat(5000))).text(name === 'credits' ? '#error' : '#stage');
    assert.ok(long.includes('<b>x') && long.length < 340, long.slice(0, 40));
  });
}

test('without a reason the plans and credits cards still say something', () => {
  assert.match(open(plansWidgetHtml(), failed()).text('#stage'), /Plans could not be loaded\./);
  assert.match(open(creditsWidgetHtml(), failed()).text('#error'), /Credit balance unavailable/);
});

test('the font card says why no upload is possible, even when the app sent no reason', () => {
  const why = (result) => { const card = fontCard.mountCard(fontUploadWidgetHtml()); card.result(result); return [card.text('status'), card.el('font').disabled]; };
  assert.deepEqual(why(failed('Sign in to Kolbo to continue. [KOLBO_AUTH_MISSING]')), ['Sign in to Kolbo to continue.', true]);
  assert.match(why(failed())[0], /could not be prepared/);
  assert.equal(why(failed())[1], true);
  assert.equal(why({ content: [] })[0], '', 'nothing arrived yet: keep waiting');
});

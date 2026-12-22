'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { widgetHtml, UI } = require('../src/apps');
const { mountCard } = require('./helpers/mount-card');

const HE = 'חתול על גג, בסגנון Pixar. מצלמה נעה ימינה.';
const show = (o) => {
  const c = mountCard(widgetHtml(UI.generation));
  c.deliver({ structuredContent: { widget: 'generation', phase: 'completed', kind: 'image', tool: 'generate_image', generation_id: 'g', prompt: HE, ...o } });
  return c;
};
const png = 'https://media.kolbo.ai/a.png', mp3 = 'https://media.kolbo.ai/a.mp3';

// dir="auto" lets the browser pick the side from the text itself.
test('text people wrote takes its own direction', () => {
  const set = { generation_ids: ['a', 'b'], prompts: [HE, 'כלב רץ בחוף'], count: 2 };
  const cards = {
    prompt: [show({ urls: [png] }), '#prompt'],
    'edit box': [show({ urls: [png] }), '#action-input'],
    error: [show({ phase: 'failed', error: 'הבקשה נדחתה על ידי Google.' }), '.k-error'],
    'track title': [show({ kind: 'audio', tool: 'generate_music', title: 'שיר ערש', urls: [mp3] }), '.k-audio-title'],
    'scene caption': [show({ kind: 'scenes', tool: 'generate_creative_director', scenes: [{ scene_number: 1, title: 'פתיחה', image_urls: [png] }] }), '#scene-cap'],
    'running tile': [show({ ...set, phase: 'generating' }), '.k-skel-cap'],
    'finished tile': [show({ ...set, generations: ['a', 'b'].map((id) => ({ generation_id: id, state: 'completed', result: { urls: [png] } })) }), '.k-skel-cap'],
    'reason on a failed tile': [show({ ...set, generations: [{ generation_id: 'a', state: 'failed', error: 'נחסם' }, { generation_id: 'b', state: 'completed', result: { urls: [png] } }] }), '.k-fail-why'],
    'status tile': [show({ kind: 'status', tool: 'get_generation_status', items: [{ id: 'a', state: 'completed', url: png, title: HE }, { id: 'b', state: 'failed', title: HE }] }), '.k-skel-cap'],
  };
  const wrong = Object.keys(cards).filter((name) => cards[name][0].$(cards[name][1]).getAttribute('dir') !== 'auto');
  assert.deepEqual(wrong, []);
});

test('a tag or a quoted prompt does not decide the direction of the words around it', () => {
  // An element with a direction of its own is skipped when the browser looks for the first letter.
  assert.equal(show({ prompt: '@Kobi רץ בחוף', urls: [png] }).$('.k-mention').getAttribute('dir'), 'ltr');
  const refused = show({ urls: [png], failed_submissions: [{ prompt: HE, error: 'Too long.' }] });
  assert.equal(refused.$('#refused').querySelector('bdi').textContent, HE);
});

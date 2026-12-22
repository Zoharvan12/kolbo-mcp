'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { widgetHtml, UI } = require('../src/apps');
const { mount } = require('./_card');

const live = (o) => ({ structuredContent: { widget: 'generation', phase: 'generating', kind: 'video', tool: 'generate_video', generation_id: 'g', prompt: 'a fox', ...o } });
async function ratioOf(payload) {
  const card = mount({ call: async () => ({ structuredContent: { state: 'processing' } }) });
  let ratio = '';
  card.el('stage').style.setProperty = (name, value) => { if (name === '--k-ar') ratio = value; };
  await card.deliver(payload);
  return ratio;
}

test('the card takes the shape that was asked for, while generating and when finished', async () => {
  for (const [asked, ratio] of [['9:16', '0.7500'], ['1:1', '1.0000'], ['4:5', '0.8000'], ['16:9', '1.7778'], ['21:9', '1.7778'], ['auto', '']]) {
    assert.equal(await ratioOf(live({ settings: { aspect_ratio: asked } })), ratio, asked + ' generating');
    assert.equal(await ratioOf(live({ phase: 'completed', urls: ['https://media.kolbo.ai/a.mp4'], settings: { aspect_ratio: asked } })), ratio, asked + ' finished');
  }
});

test('a portrait card stays as wide as the card, and tall tiles stay within reach', () => {
  const html = widgetHtml(UI.generation);
  // Without it a portrait canvas, capped in height, shrinks its own width and leaves half the card empty.
  assert.ok(html.includes('.k-gen #stage > .k-gen-grid.n1, .k-gen #stage > .k-viewer { width: 100%; }'));
  assert.ok(html.includes('.k-gen .k-gen-grid:not(.n1) > div { max-height: 300px; }'));
});

test('batch captions start at a whole word', async () => {
  const same = 'A cinematic wide shot of misty mountains at sunrise with soft light. ';
  const card = mount({ call: async () => ({ structuredContent: { state: 'processing' } }) });
  await card.deliver(live({ generation_ids: ['a', 'b'], count: 2, prompts: [same + 'Woman runs', same + 'Woman reads'] }));
  assert.match(card.text('stage'), /… runs … reads/);
});

// A card's script is a template literal: a single backslash is gone before the browser sees it,
// and what is left still parses, so nothing else notices.
test('no card script loses a backslash on its way to the browser', () => {
  const dir = path.join(__dirname, '../src/apps/widgets');
  for (const file of fs.readdirSync(dir)) {
    const script = /const SCRIPT = `([\s\S]*?)\n`;/.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!script) continue;
    script[1].split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      assert.doesNotMatch(line.replace(/\\\\/g, ''), /\\[dDsSwWbB.+*?()[\]{}^$|/-]/, `${file}, script line ${i + 1}`);
    });
  }
});

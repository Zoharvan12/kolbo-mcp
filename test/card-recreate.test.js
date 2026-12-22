'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

const recreate = async (sc) => {
  const card = mount({});
  await card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', ...sc } });
  await card.click('btn-recreate');
  assert.equal(card.messages.length, 1);
  return card.messages[0];
};
const mp4 = (id) => ({ generation_id: id, state: 'completed', result: { urls: ['https://media.kolbo.ai/' + id + '.mp4'] } });

test('Recreate on a set says which set, every prompt and the settings', async () => {
  const text = await recreate({
    kind: 'video', tool: 'generate_video', model: 'seedance-2-5', prompts: ['A fox runs', 'x'.repeat(1500)], generation_ids: ['v1', 'v2'],
    settings: { resolution: '1080p', aspect_ratio: '9:16', duration: 5 }, generations: [mp4('v1'), mp4('v2')],
  });
  assert.equal(text, ['Recreate this with the same settings', 'Model: seedance-2-5', 'Resolution: 1080p', 'Aspect ratio: 9:16', 'Duration: 5 seconds',
    'Prompts:', '1. A fox runs', '2. ' + 'x'.repeat(999) + '…', 'Generation ids: v1, v2', '(from the Video Generation widget)'].join('\n'));
});

test('Recreate never names a model that is not one', async () => {
  const text = await recreate({ kind: 'status', tool: 'get_generation_status', model: 'Generations', items: [{ id: 'v1', state: 'completed', url: 'https://media.kolbo.ai/1.mp4' }] });
  assert.doesNotMatch(text, /Model:/);
});

test('Recreate on one result keeps its prompt', async () => {
  const text = await recreate({ kind: 'image', tool: 'generate_image', generation_id: 'g1', model: 'nano-banana-2', prompt: 'A fox', urls: ['https://media.kolbo.ai/a.png'] });
  assert.equal(text, 'Recreate this with the same settings\nModel: nano-banana-2\nPrompt: A fox\nGeneration id: g1\n(from the Image Generation widget)');
});

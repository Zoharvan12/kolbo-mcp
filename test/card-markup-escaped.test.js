'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

test('the kind printed on the card cannot carry markup', async () => {
  for (const count of [1, 3]) {
    const card = mount({ call: async () => ({}) });
    await card.deliver({ content: [], structuredContent: { widget: 'generation', phase: 'completed', tool: 'generate_image', kind: '<img src=x onerror=alert(1)>', count, urls: ['https://media.kolbo.ai/a.png'], settings: {} } });
    assert.ok(!card.html('chips').includes('<img src=x'), card.html('chips'));
    assert.ok(card.html('chips').includes('&lt;img src=x'), card.html('chips'));
  }
});

test('nor can the Visual DNA count of an older payload', async () => {
  const card = mount({ call: async () => ({}) });
  await card.deliver({ content: [], structuredContent: { widget: 'generation', phase: 'completed', tool: 'generate_image', kind: 'image', urls: ['https://media.kolbo.ai/a.png'], settings: { visual_dna: '<img src=x onerror=alert(1)>' } } });
  assert.ok(!card.html('chips').includes('<img src=x'), card.html('chips'));
});

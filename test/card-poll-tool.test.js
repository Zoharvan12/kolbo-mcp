'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

test('a result cannot make the card run anything but a status check', async () => {
  const live = (poll_tool, status_args) => ({ structuredContent: { widget: 'generation', phase: 'generating', kind: 'image', tool: 'generate_image', generation_id: 'g1', poll_tool, status_args } });
  const asked = async (payload) => {
    const card = mount({ call: async () => ({ structuredContent: { state: 'processing' } }) });
    await card.deliver(payload);
    await card.pass(20000);
    return [...new Set(card.calls.map((c) => c.name))];
  };
  assert.deepEqual(await asked(live('transfer_project', { project_id: 'p', email: 'x@example.test' })), ['get_generation_status']);
  assert.deepEqual(await asked(live('get_generation_status', { generation_id: 'g1' })), ['get_generation_status']);
  assert.deepEqual(await asked(live('get_creative_director_status', { generation_id: 'g1' })), ['get_creative_director_status']);
});

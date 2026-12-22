'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./_card');

const TIMED_OUT = 'Request timed out after 120s: POST /v1/generate/video. The job may still be running server-side — poll get_generation_status before retrying. Raise KOLBO_HTTP_TIMEOUT_MS if this is a legitimately slow endpoint. [REQUEST_TIMEOUT]';
const NO_ANSWER = 'Could not reach Kolbo at api.kolbo.ai. Check the internet connection, VPN or firewall. If this was a generation, check get_generation_status or list_media before trying again; it may have started.';
const show = async (text) => {
  const card = mount({});
  await card.input('generate_video', { prompt: 'a fox' });
  await card.deliver({ isError: true, content: [{ type: 'text', text }] });
  return card;
};

test('a request Kolbo never confirmed is explained in plain words, with no button that does nothing', async () => {
  for (const text of [TIMED_OUT, NO_ANSWER]) {
    const card = await show(text);
    assert.match(card.text('stage'), /did not confirm this request\. It may still be running/);
    assert.doesNotMatch(card.text('stage'), /KOLBO_|POST|get_generation_status/);
    assert.equal(card.text('actions'), 'Open in Kolbo', 'only what works: no Check status, and no Try Again on a job that may be running');
    await card.click('tracking-open');
    assert.deepEqual(card.links, ['https://app.kolbo.ai/video-tools?tool=create-video']);
  }
});

test('an upload that ran out of time never reached the request, so it can be tried again', async () => {
  const card = await show('Upload timed out after 600s: POST /v1/media/upload');
  assert.equal(card.chip(), 'Failed');
  assert.match(card.text('actions'), /Try Again/);
});

test('a finished card still opens its own session', async () => {
  const card = mount({});
  await card.deliver({ structuredContent: { widget: 'generation', phase: 'completed', kind: 'video', tool: 'generate_elements', generation_id: 'g', session_id: 's 1', project_id: 'p1', urls: ['https://media.kolbo.ai/a.mp4'] } });
  await card.click('btn-open');
  assert.deepEqual(card.links, ['https://app.kolbo.ai/video-tools?session=s%201&tool=create-video&mode=elements&project=p1']);
});

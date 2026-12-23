'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi, httpError } = require('./_card');

const WHY = 'The prompt was blocked: it names a real public figure.';
function setup(options) {
  let n = 0;
  return tools(fakeApi({
    'POST /v1/generate/video': (p, body) => { if (/president/.test(body.prompt)) throw httpError(400, WHY); return { success: true, generation_id: 'v' + (++n), session_id: 's1' }; },
    '/^GET /v1/generate/v[0-9]/status$/': (p) => ({ success: true, state: 'completed', result: { urls: [`https://media.kolbo.ai/${p.split('/')[3]}.mp4`] } }),
  }), options);
}

test('a prompt the server refused is named on the card with its reason, running and finished', async () => {
  for (const prompts of [['a lake', 'the president dances', 'a hill'], ['a lake', 'the president dances']]) {
    const call = setup();
    const sent = await call('generate_video', { prompts, model: 'veo-3' });
    assert.deepEqual(sent.structuredContent.failed_submissions, [{ prompt: 'the president dances', error: WHY }]);
    const card = mount({ call });
    await card.deliver(sent);
    assert.equal(card.text('refused'), 'Not accepted: “the president dances”. ' + WHY);
    await card.pass(30000);
    assert.ok(card.html('stage').includes('v1.mp4'));
    assert.equal(card.text('refused'), 'Not accepted: “the president dances”. ' + WHY);
    const again = mount({ call, storage: card.storage });
    await again.deliver(sent);
    assert.match(again.text('refused'), /Not accepted/);
  }
});

test('the one accepted prompt of a set is followed until it finishes', async () => {
  const call = tools(fakeApi({
    'POST /v1/generate/video': (p, body) => { if (/president/.test(body.prompt)) throw httpError(400, WHY); return { success: true, generation_id: 'v1' }; },
    'GET /v1/generate/v1/status': (p, b, nth) => (nth < 3 ? { success: true, state: 'processing' } : { success: true, state: 'completed', result: { urls: ['https://media.kolbo.ai/v1.mp4'] } }),
  }));
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompts: ['a lake', 'the president dances'], model: 'veo-3' }));
  await card.pass(1000);
  assert.ok(!/Recreate/.test(card.text('actions')), 'a running card must not look finished');
  await card.pass(30000);
  assert.ok(card.html('stage').includes('v1.mp4'), card.html('stage'));
  assert.match(card.text('refused'), /Not accepted/);
});

test('nothing is said when every prompt was accepted', async () => {
  const call = setup();
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompts: ['a lake', 'a hill'], model: 'veo-3' }));
  assert.equal(card.text('refused'), '');
});

test('the blocking answer carries the refusal too, and a warning reaches the assistant', async () => {
  const out = await setup({})('generate_video', { prompts: ['a lake', 'the president dances', 'a hill'], model: 'veo-3' });
  assert.equal(out.structuredContent.failed_submissions[0].error, WHY);
  const speech = tools(fakeApi({ 'POST /v1/generate/speech': { success: true, generation_id: 'a1' }, 'GET /v1/generate/a1/status': { success: true, state: 'processing' }, 'GET /v1/voices': { voices: [{ voice_id: 'x', name: 'Sarah' }] } }), { apps: true });
  process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = 'test'; // submit card, without the inline wait
  try {
    const said = await speech('generate_speech', { text: 'hi', voice: 'nobody', model: 'eleven_v4' });
    assert.match(said.structuredContent.warning, /not in the Kolbo voice catalog/);
  } finally { delete process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE; }
});

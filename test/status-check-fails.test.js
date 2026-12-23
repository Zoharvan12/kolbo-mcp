'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount, tools, fakeApi, httpError } = require('./_card');

const URL1 = 'https://media.kolbo.ai/v1.mp4';
const done = { success: true, state: 'completed', result: { urls: [URL1] } };
const fail = (status, message) => () => { throw httpError(status, message); };
function setup(status) {
  let n = 0;
  return tools(fakeApi({
    'POST /v1/generate/video': () => ({ success: true, generation_id: 'v' + (++n), session_id: 's1' }),
    'POST /v1/generate/creative-director': { success: true, generation_id: 'c1' },
    ...status,
  }));
}

test('the status answer says why a generation could not be checked', async () => {
  const call = setup({ 'GET /v1/generate/v1/status': fail(404, 'Generation not found'), 'GET /v1/generate/v2/status': done });
  const one = await call('get_generation_status', { generation_id: 'v1' });
  assert.deepEqual([one.structuredContent.state, one.structuredContent.error, one.structuredContent.http_status], ['unknown', 'Generation not found', 404]);
  assert.ok(!('http_status' in JSON.parse(one.content[0].text)), 'the text answer keeps its shape');
  const [bad, good] = (await call('get_generation_status', { generation_ids: ['v1', 'v2'] })).structuredContent.items;
  assert.deepEqual([bad.state, bad.error, bad.http_status], ['unknown', 'Generation not found', 404]);
  assert.deepEqual([good.error, good.http_status], [undefined, undefined]);
});

test('an unknown id or an expired sign-in stops within a few checks and says why', async () => {
  for (const [status, message, shown] of [[404, 'Generation not found', 'Generation not found'], [401, 'Please sign in again [KOLBO_AUTH_EXPIRED]', 'Please sign in again']]) {
    for (const [tool, args, checks] of [
      ['generate_video', { prompt: 'a lake', model: 'veo-3' }, 3],
      ['generate_video', { prompts: ['a lake', 'a hill'], model: 'veo-3' }, 3],
      ['generate_creative_director', { prompt: 'a launch', scene_count: 2 }, 3],
    ]) {
      const call = setup({ '/^GET /': fail(status, message) });
      const card = mount({ call });
      await card.deliver(await call(tool, args));
      await card.pass(90000);
      assert.equal(card.chip(), 'Tracking paused', `${tool} ${status}: ${card.chip()}`);
      assert.ok(card.text('stage').includes(shown), card.text('stage'));
      assert.ok(!card.text('stage').includes('['), 'no codes on the card: ' + card.text('stage'));
      assert.equal(card.calls.length, checks);
    }
  }
});

test('Check status picks the generation up again', async () => {
  let signedIn = false;
  const call = setup({ 'GET /v1/generate/v1/status': () => { if (!signedIn) throw httpError(401, 'Please sign in again'); return done; } });
  const card = mount({ call });
  await card.deliver(await call('generate_video', { prompt: 'a lake', model: 'veo-3' }));
  await card.pass(90000);
  signedIn = true;
  await card.click('status-btn');
  await card.pass(3000);
  assert.ok(card.html('stage').includes(URL1));
});

test('a server error is waited out', async () => {
  for (const failures of [2, 8]) {
    const call = setup({ 'GET /v1/generate/v1/status': (p, b, nth) => { if (nth <= failures) throw httpError(500, 'Internal error'); return done; } });
    const card = mount({ call });
    await card.deliver(await call('generate_video', { prompt: 'a lake', model: 'veo-3' }));
    await card.pass(failures * 32000);
    assert.ok(card.html('stage').includes(URL1), failures + ' errors: ' + card.text('stage'));
    assert.ok(card.calls.length <= failures + 1, 'checks slow down while the server is failing');
  }
});

test('one id of a set that cannot be checked does not hide the finished ones', async () => {
  const call = setup({ 'GET /v1/generate/v1/status': done, 'GET /v1/generate/v2/status': fail(404, 'Generation not found') });
  const card = mount({ call });
  const sent = await call('generate_video', { prompts: ['a lake', 'a hill'], model: 'veo-3' });
  await card.deliver(sent);
  await card.pass(90000);
  assert.ok(card.html('stage').includes(URL1));
  assert.match(card.html('stage'), /Generation not found/);
  assert.match(card.chip(), /1 not checked/);
  assert.equal(card.calls.length, 3);
});

'use strict';
// Social Planner: what an agent is told before it posts in public, and what it gets back.
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerSocialTools } = require('../src/tools/social');
const { realServer } = require('./support/real-server');

const ID = 'a'.repeat(24);
const ID2 = 'b'.repeat(24);

function setup(reply = () => ({ success: true })) {
  const reg = {};
  const calls = [];
  const server = { _registeredTools: reg, tool(name, description, shape, fn) { reg[name] = { description, shape, fn }; } };
  const rec = (method) => async (path, body, options) => { calls.push({ method, path, body, options }); return reply({ method, path, body }); };
  registerSocialTools(server, { get: rec('GET'), post: rec('POST'), patch: rec('PATCH'), put: rec('PUT'), delete: rec('DELETE') });
  const call = (name, args) => reg[name].fn(z.object(reg[name].shape).parse(args));
  return { reg, calls, call };
}
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const parse = (r) => JSON.parse(r.content[0].text);

// ---- F132: a time that has passed
test('a scheduled time that has passed is refused before anything is posted', async () => {
  const { calls, call } = setup();
  const past = ['2020-01-01T18:00:00', '2020-01-01T18:00:00+02:00', ago(6), ago(6).replace('Z', ''), ago(6).replace('T', ' ').replace('Z', '')];
  for (const scheduled_at of past) {
    const r = await call('publish_social_post', { account_id: ID, format: 'reel', scheduled_at });
    assert.equal(r.isError, true, scheduled_at);
    assert.match(r.content[0].text, /has already passed/);
    assert.match(r.content[0].text, /nothing was posted/i);
  }
  // One target in the past refuses the whole batch; a target's own time wins over the shared one.
  assert.equal((await call('cross_post_social', { targets: [{ account_id: ID }, { account_id: ID2, scheduled_at: past[0] }], format: 'reel' })).isError, true);
  assert.equal((await call('cross_post_social', { targets: [{ account_id: ID }], scheduled_at: past[1], format: 'reel' })).isError, true);
  assert.deepEqual(calls, []);
});

test('every other schedule value still reaches the API unchanged', async () => {
  const { calls, call } = setup();
  const future = new Date(Date.now() + 3600000).toISOString();
  const ok = [undefined, '', 'next_slot', future, future.replace('Z', ''), ago(4), 'not a date'];
  for (const scheduled_at of ok) assert.ok(!(await call('publish_social_post', { account_id: ID, format: 'reel', scheduled_at })).isError, String(scheduled_at));
  assert.deepEqual(calls.map((c) => c.body.scheduled_at), ok);
  await call('cross_post_social', { targets: [{ account_id: ID, scheduled_at: 'next_slot' }], scheduled_at: ago(600), format: 'reel' });
  assert.equal(calls.length, ok.length + 1);
  // Moving a queued post to a past time is the documented way to send it now.
  await call('update_social_post', { post_id: ID, scheduled_at: ago(600) });
  assert.equal(calls.length, ok.length + 2);
});

test('every schedule argument says that the offset is required and what a past time does', () => {
  const { reg } = setup();
  const target = reg.cross_post_social.shape.targets.element.shape.scheduled_at;
  for (const field of [reg.publish_social_post.shape.scheduled_at, reg.cross_post_social.shape.scheduled_at, target, reg.update_social_post.shape.scheduled_at]) {
    assert.match(field.description, /offset/);
    assert.match(field.description, /read as UTC/);
    assert.match(field.description, /past|passed/);
  }
});

// ---- The biggest plan connects 25 accounts (kolbo-api MAX_PLAN_ACCOUNTS, 2026-12-31)
test('one cross-post takes 25 accounts and not one more, as its description says', async () => {
  const { reg, calls, call } = setup();
  const targets = (n) => Array.from({ length: n }, (_, i) => ({ account_id: String(i).padStart(24, '0') }));
  await call('cross_post_social', { targets: targets(25), format: 'reel' });
  assert.equal(calls[0].body.targets.length, 25);
  await assert.rejects(async () => call('cross_post_social', { targets: targets(26), format: 'reel' }), z.ZodError);
  assert.equal(calls.length, 1);
  assert.match(reg.cross_post_social.description, /up to 25/);
});

// ---- F140: YouTube uploads are private unless a setting says otherwise
test('the posting tools say that a YouTube upload stays private unless privacy is set', () => {
  const { reg } = setup();
  for (const name of ['publish_social_post', 'cross_post_social', 'get_social_capabilities']) {
    assert.match(reg[name].description, /YouTube [^.]*PRIVATE unless settings\.privacy is public or unlisted/, name);
  }
  assert.match(reg.publish_social_post.description, /ask the user which/);
});

// ---- F141: cancelling one run of a repeating post does not end the series
test('cancel_social_post says that a repeating post goes on and names the tool that ends it', () => {
  const { reg } = setup();
  assert.match(reg.cancel_social_post.description, /skips only this run/);
  assert.match(reg.cancel_social_post.description, /stop_social_post_repeat/);
});

// ---- F129: a slow upload must not invite a second public post
test('a post still uploading answers inside the host limit and says not to post again', async () => {
  const timeout = Object.assign(new Error('Request timed out after 45s: POST /v1/social/posts. ... poll get_generation_status before retrying.'), { code: 'REQUEST_TIMEOUT', status: 504 });
  const { calls, call } = setup(() => { throw timeout; });
  const sends = [
    ['publish_social_post', { account_id: ID, format: 'video' }],
    ['cross_post_social', { targets: [{ account_id: ID }], format: 'video' }],
    ['retry_social_post', { post_id: ID }],
  ];
  for (const [name, args] of sends) {
    const r = await call(name, args);
    const body = parse(r);
    assert.ok(!r.isError, name);
    assert.equal(body.pending, true);
    assert.match(body.message, /list_social_posts/);
    assert.match(body.message, /do not call this tool again/i);
    assert.doesNotMatch(r.content[0].text, /get_generation_status/);
  }
  for (const c of calls) assert.ok(c.options.timeoutMs < 60000, 'answers before a 60 s host gives up');
});

// The API writes the post row, then calls the platform, with no check for a repeat: after a lost answer the post may be live.
const LOST = {
  'a dropped connection': () => { throw new TypeError('fetch failed'); },
  'a gateway page': { status: 502, raw: '<html>502</html>' },
  'a cut-off answer': { status: 200, raw: '{"success":true,"po' },
  'a time-out': () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); },
};
const POSTS = [
  ['publish_social_post', { account_id: ID, format: 'video' }, '/v1/social/posts'],
  ['cross_post_social', { targets: [{ account_id: ID }], format: 'video' }, '/v1/social/posts/batch'],
  ['retry_social_post', { post_id: ID }, `/v1/social/posts/${ID}/retry`],
];
const MESSAGES = [
  ['reply_social_comment', { post_id: ID, text: 'Thanks!' }, `/v1/social/posts/${ID}/comments`, 'list_social_comments'],
  ['send_social_message', { account_id: ID, recipient_id: 'p1', text: 'Hi' }, `/v1/social/accounts/${ID}/messages`, 'get_social_conversation'],
  ['create_social_broadcast', { account_id: ID, text: 'Hi', confirm: true }, '/v1/social/broadcasts', 'get_social_broadcast'],
];

for (const [what, reply] of Object.entries(LOST)) {
  test(`${what} after sending a post says to look in the calendar, not to post again`, async (t) => {
    for (const [name, args, path] of POSTS) {
      const r = await realServer(t, { [`POST ${path}`]: reply }).call(name, args);
      assert.equal(parse(r).pending, true, name);
      assert.match(parse(r).message, /do not call this tool again.*list_social_posts/i);
      assert.doesNotMatch(r.content[0].text, /generation|list_media/);
    }
  });

  test(`${what} after sending a reply or message says to look before sending it again`, async (t) => {
    for (const [name, args, path, look] of MESSAGES) {
      await assert.rejects(realServer(t, { [`POST ${path}`]: reply }).call(name, args), (err) => {
        assert.match(err.message, /may already have been sent/, name);
        assert.ok(err.message.includes(look), err.message);
        assert.doesNotMatch(err.message, /generation|list_media/);
        return true;
      });
    }
  });
}

test('a failure the API reports itself, and a connection that never left, stay normal errors', async (t) => {
  for (const [name, args, path] of [...POSTS, ...MESSAGES]) {
    const refused = realServer(t, { [`POST ${path}`]: { status: 500, body: { success: false, error: 'The platform refused it' } } });
    await assert.rejects(refused.call(name, args), /^KolboApiError: The platform refused it$/);
    const offline = realServer(t, { [`POST ${path}`]: () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
    await assert.rejects(offline.call(name, args), (err) => /Could not reach Kolbo/.test(err.message) && !/already have been sent/.test(err.message));
  }
});

test('any other failure of a post still surfaces as the error it is', async () => {
  const { call } = setup(() => { throw Object.assign(new Error('Account not found [NOT_FOUND]'), { code: 'NOT_FOUND', status: 404 }); });
  await assert.rejects(call('publish_social_post', { account_id: ID, format: 'video' }), /Account not found/);
});

test('the posting tools say to check the calendar after a timeout', () => {
  const { reg } = setup();
  for (const name of ['publish_social_post', 'cross_post_social']) assert.match(reg[name].description, /time[sd]? out[^.]*list_social_posts/, name);
});

// ---- F144: a full calendar is up to 500 posts, far more than a chat can hold
test('list_social_posts limit keeps the newest posts, those sent at once included', async () => {
  // The API sorts by scheduled_at, so posts sent at once (no scheduled_at) come last, whatever their age.
  const posts = [
    { id: 'future', scheduled_at: '2027-01-10T10:00:00.000Z', created_at: '2026-12-01T10:00:00.000Z' },
    { id: 'old-scheduled', scheduled_at: '2026-10-01T10:00:00.000Z', created_at: '2026-09-01T10:00:00.000Z' },
    { id: 'today', scheduled_at: null, created_at: '2026-12-22T10:00:00.000Z' },
    { id: 'older', scheduled_at: null, created_at: '2026-08-01T10:00:00.000Z' },
  ];
  const { calls, call, reg } = setup(() => ({ success: true, posts }));
  const cut = parse(await call('list_social_posts', { limit: 2 }));
  assert.deepEqual(cut.posts.map((p) => p.id), ['future', 'today']);
  assert.equal(cut.has_more, true);
  assert.equal(parse(await call('list_social_posts', { limit: 4 })).has_more, undefined);
  // Without limit the answer is exactly what the API sent.
  assert.deepEqual(parse(await call('list_social_posts', { from: '2026-12-01' })), { success: true, posts });
  assert.equal(calls[2].path, '/v1/social/posts?from=2026-12-01');
  assert.match(reg.list_social_posts.description, /limit/);
});

// ---- F145: older posts of an account are behind next
test('list_social_account_posts goes past the first page', async () => {
  const { calls, call, reg } = setup();
  await call('list_social_account_posts', { account_id: ID, limit: 25, after: 'QVFI/x=' });
  assert.equal(calls[0].path, `/v1/social/accounts/${ID}/recent-posts?limit=25&after=QVFI%2Fx%3D`);
  assert.match(reg.list_social_account_posts.description, /next/);
});

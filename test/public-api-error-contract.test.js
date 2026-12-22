const test = require('node:test');
const assert = require('node:assert/strict');

const KolboClient = require('../src/client');

function jsonResponse(data, status = 400) {
  return {
    ok: false,
    status,
    statusText: 'Error',
    headers: { get: () => null },
    json: async () => data,
  };
}

test('MCP errors hide upstream names and internal financial details', async (t) => {
  t.mock.method(global, 'fetch', async () => jsonResponse({
    success: false,
    code: 'UPSTREAM_FAILED',
    error: 'toapi: request failed at api.toapis.com',
    provider_cost_usd: 0.64,
    pricing_details: { margin: -20 },
    failure: { provider: 'toapi', category: 'server_error', retryable: true },
  }));

  const client = new KolboClient({ apiKey: 'test-key', apiBase: 'https://example.test/api' });
  await assert.rejects(
    client.get('/v1/example'),
    (error) => {
      assert.doesNotMatch(error.message, /toapi|provider_cost|margin/i);
      assert.deepEqual(error.data, {
        code: 'UPSTREAM_FAILED',
        failure: { category: 'server_error', retryable: true },
      });
      return true;
    }
  );
});

const refusal = async (t, body, status = 400) => {
  t.mock.method(global, 'fetch', async () => jsonResponse({ success: false, ...body }, status));
  return new KolboClient({ apiKey: 'test-key', apiBase: 'https://example.test/api' }).patch('/v1/example', {}).then(() => null, (error) => error);
};

test('a refusal with a list of reasons names each one', async (t) => {
  const story = await refusal(t, { error: 'Some blocks need fixing', code: 'INVALID_STORY', errors: [
    { index: 3, field: 'media_id', message: 'step block needs a media_id' }, { index: 0, field: 'text', message: 'text is empty' }] });
  assert.equal(story.message, 'Some blocks need fixing (block 3: step block needs a media_id; block 0: text is empty) [INVALID_STORY]');
  t.mock.restoreAll();
  const move = await refusal(t, { error: 'None of the given sessions can be moved', code: 'NOTHING_TO_MOVE', failed: [
    { session_id: '66aa', code: 'SESSION_NOT_FOUND', message: 'Session not found' }] });
  assert.equal(move.message, 'None of the given sessions can be moved (66aa: Session not found) [NOTHING_TO_MOVE]');
  t.mock.restoreAll();
  const editor = await refusal(t, { error: 'Invalid editor request', code: 'INVALID_INPUT', details: [
    { path: 'operations.0.item.duration', message: 'Expected number, received string' }] });
  assert.equal(editor.message, 'Invalid editor request (operations.0.item.duration: Expected number, received string) [INVALID_INPUT]');
});

test('the list of reasons stays short and leaks nothing', async (t) => {
  const many = await refusal(t, { error: 'Bad', code: 'X', errors: Array.from({ length: 40 }, (_, index) => ({ index, message: 'wrong '.repeat(60) })) });
  assert.ok(many.message.length < 560, String(many.message.length));
  assert.match(many.message, / \[X\]$/, 'the code stays last');
  t.mock.restoreAll();
  const upstream = await refusal(t, { error: 'Bad', code: 'X', errors: [{ index: 1, message: 'refused by api.toapis.com' }, { index: 2, provider_cost_usd: 0.6 }, 'raw text', null] });
  assert.equal(upstream.message, 'Bad (block 1: not accepted) [X]');
  t.mock.restoreAll();
  const odd = await refusal(t, { error: 'Bad', code: 'X', errors: { a: 1 }, details: 'provider text', failed: 3 });
  assert.equal(odd.message, 'Bad [X]');
});

test('an out-of-credits refusal keeps the numbers, and only that one does', async (t) => {
  const body = { error: 'Not enough credits', code: 'INSUFFICIENT_CREDITS', balance: 40, required: 900, provider_cost_usd: 1.2, pricing_url: 'https://x.test' };
  assert.deepEqual((await refusal(t, body, 403)).data, { code: 'INSUFFICIENT_CREDITS', balance: 40, required: 900 });
  t.mock.restoreAll();
  assert.deepEqual((await refusal(t, { ...body, balance: 0, required: 10, required_is_minimum: true }, 403)).data,
    { code: 'INSUFFICIENT_CREDITS', balance: 0, required: 10, required_is_minimum: true });
  t.mock.restoreAll();
  assert.deepEqual((await refusal(t, { ...body, balance: '40', required: null, required_is_minimum: 'yes' }, 403)).data, { code: 'INSUFFICIENT_CREDITS' });
  t.mock.restoreAll();
  assert.deepEqual((await refusal(t, { ...body, code: 'OTHER' }, 403)).data, { code: 'OTHER' });
});

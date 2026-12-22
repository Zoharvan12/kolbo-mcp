'use strict';
// The API refuses a cancel for different reasons (kolbo-api utils/stopGeneration.js), and
// what the user is told has to match: "already finished" is wrong for a job still rendering.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const CASES = [
  // code, HTTP status, API sentence, what the hint must say, what it must not say
  ['CANNOT_CANCEL', 409, 'Cannot cancel generation with status: completed', /already reached a final state/, /still/],
  ['NOT_IN_PROGRESS', 409, 'Generation is no longer cancellable', /already reached a final state/, /still/],
  ['PROVIDER_ALREADY_RUNNING', 409, 'This generation is already rendering and can no longer be cancelled.', /still rendering.*cannot be stopped.*charged.*get_generation_status/s, /already finished|final state/],
  ['PROVIDER_ALREADY_COMPLETED', 500, 'This generation has already completed and can no longer be cancelled.', /finished.*get_generation_status/s, /generation_id is correct/],
  ['CANCELLATION_SETTLEMENT_PENDING', 503, 'Generation cancelled. Credit settlement is pending. Please retry shortly.', /is cancelled.*credits/s, /Cancel failed|already finished/],
  ['PROVIDER_STATUS_UNAVAILABLE', 500, 'Please try cancelling again shortly.', /may still be running.*once more/s, /generation_id is correct|already finished/],
  ['NOT_FOUND', 404, 'Generation not found', /Check the generation_id is correct/, /already finished/],
];

for (const [code, status, error, says, never] of CASES) {
  test(`${code}: the hint says what really happened`, async (t) => {
    const { call } = realServer(t, { 'POST /v1/generate/g1/cancel': { status, body: { success: false, generation_id: 'g1', error, code } } });
    const out = json(await call('cancel_generation', { generation_id: 'g1' }));
    assert.deepEqual(Object.keys(out), ['generation_id', 'cancelled', 'reason', '_hint']);
    assert.equal(out.cancelled, false);
    assert.match(out.reason, new RegExp(error.slice(0, 20)));
    assert.match(out._hint, says);
    assert.doesNotMatch(out._hint, never);
  });
}

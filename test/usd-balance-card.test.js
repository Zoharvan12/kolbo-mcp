'use strict';
// A dollar-billed key has a dollar balance. The card must show it instead of "unavailable".
const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./card-host');

const open = (sc) => { const w = mount('credits'); w.deliver({ widget: 'credits', currency: 'USD', account: 'user:abc', ...sc }); return w; };

test('a dollar balance is shown as dollars', () => {
  const w = open({ available_usd: '$1234.50', reserved_usd: '$0.0000' });
  assert.equal(w.node('error').hidden, true, 'the balance is called unavailable');
  assert.equal(w.node('balance').hidden, false);
  assert.equal(w.node('total').textContent, '$1,234.50');
  assert.equal(w.node('title').textContent, 'Balance');
  assert.equal(open({ available_usd: '$0.0000', reserved_usd: '$0.0000' }).node('total').textContent, '$0.00');
  assert.equal(w.node('toggle').hidden, true, 'there are no plan credits or packs behind a dollar balance');
  assert.equal(w.node('label').textContent, 'available');
  assert.doesNotMatch(w.html('total') + w.node('label').textContent, /user:abc|credit/);
});

test('money held for running jobs is named', () => {
  assert.equal(open({ available_usd: '$5.00', reserved_usd: '$0.40' }).node('label').textContent, 'available, $0.40 held for running jobs');
});

test('a credits balance after a dollar one is a credits card again', () => {
  const w = open({ available_usd: '$5.00', reserved_usd: '$0.40' });
  w.deliver({ widget: 'credits', credits: { total: 12, plan_credits: 12 } });
  assert.equal(w.node('total').textContent, '12');
  assert.equal(w.node('title').textContent, 'Credits');
  assert.equal(w.node('label').textContent, 'available');
  assert.equal(w.node('toggle').hidden, false);
});

test('no balance at all is still unavailable', () => {
  assert.equal(open({}).node('error').hidden, false);
});

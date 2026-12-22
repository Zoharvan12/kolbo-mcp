'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { html, mount } = require('./card-host');

const open = (...payloads) => {
  const w = mount('credits');
  payloads.forEach((credits) => w.deliver({ widget: 'credits', credits }));
  return w;
};

test('F081: Details are offered only when the parts explain the total', () => {
  // Older accounts: a real balance that sits in none of the three buckets.
  const old = open({ total: 1003.3, plan_credits: 0, credit_pack: 0, redemption: 0 });
  assert.equal(old.node('total').textContent, '1,003.3');
  assert.equal(old.node('toggle').hidden, true, 'Details would list three zeros under a real balance');
  assert.equal(old.node('breakdown').hidden, true);
  // Float buckets add up within a hair.
  assert.equal(open({ total: 0.3, plan_credits: 0.1, credit_pack: 0.2, redemption: 0 }).node('toggle').hidden, false);
  assert.equal(open({ total: 12.5, plan_credits: 12.5 }).node('toggle').hidden, false, 'a missing part is not a mismatch');
  assert.equal(open({ total: 0, plan_credits: 0, credit_pack: 0, redemption: 0 }).node('toggle').hidden, false);
  assert.match(html('credits'), /#toggle\[hidden\]/, '.k-text-btn sets display, so hidden needs the rule');
});

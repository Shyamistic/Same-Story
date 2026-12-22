import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, selectCases, validateSpec } from '../src/engine.js';
import { blindCases, buildRound, canApprove, makeFixture, shouldReuseRound, validateAnswers } from '../src/round.js';
import { afterDiscount, beforeDiscount, verifyCheckout } from '../examples/checkout/checkout.js';
import { createDemo } from '../web/demo.js';
import { checkRun, runFixture } from '../src/test-results.js';

test('the Forge backend loads and exposes callable entry points', async () => {
  // Forge supplies this object on deployment. No service is invoked by this import.
  globalThis.__forge_runtime__ = { tracing: {} };
  try {
    const entry = await import('../src/index.js');
    for (const key of ['handler', 'generateRound', 'getBlindCases', 'submitPredictions', 'getApprovedExamples', 'lookupDecision']) {
      assert.equal(typeof entry[key], 'function', key);
    }
  } finally {
    delete globalThis.__forge_runtime__;
  }
});

const story = 'Give free shipping on orders of at least $75. Allow coupons.';
test('only reuse a ready or pending round when it belongs to the same issue revision', () => {
  const existing = { state: 'ready', revision: 'old' };
  assert.equal(shouldReuseRound(existing, 'new', false), false);
  assert.equal(shouldReuseRound(existing, 'old', false), true);
  assert.equal(shouldReuseRound({ state: 'pending', revision: 'old', startedAt: 100 }, 'new', false, 101), false);
  assert.equal(shouldReuseRound({ state: 'pending', revision: 'old', startedAt: 100 }, 'old', false, 101), true);
});
const issue = { id: '1', key: 'SHOP-12', revision: 'named-revision', story };
const draft = {
  status: 'ready', question: 'Does the order ship free?',
  fields: [
    { id: 'subtotal', label: 'Subtotal', type: 'integer', min: 0, max: 100, anchor: 80 },
    { id: 'coupon', label: 'Coupon', type: 'integer', min: 0, max: 20, anchor: 10 }
  ],
  outcomes: [{ id: 'free', label: 'Free shipping' }, { id: 'charge', label: 'Charge shipping' }],
  constraints: [{ left: { field: 'subtotal' }, op: 'gte', right: { field: 'coupon' } }],
  readings: [false, true].flatMap(discount => ['gte', 'gt'].map(op => ({
    assumption: 'Threshold basis and comparator', source: 'orders of at least $75', otherwise: 'charge',
    rows: [{
      when: [{ left: { field: 'subtotal', ...(discount ? { minus: 'coupon' } : {}) }, op, right: 75 }],
      then: 'free'
    }]
  })))
};

test('selects the minimum cases and explores rule inputs without hand-writing candidate orders', () => {
  const { cases, distinguished, readingPairs } = selectCases(validateSpec(draft, story));
  assert.equal(cases.length, 2);
  assert.equal(distinguished, 6);
  assert.equal(readingPairs, 6);
  const signatures = draft.readings.map(rule => cases.map(c => evaluate(rule, c.values)).join());
  assert.equal(new Set(signatures).size, 4);
  assert.ok(cases.every(c => c.values.subtotal >= c.values.coupon));
});

test('declines unsupported requirements and rejects invented source quotes and operators', () => {
  const unsupported = buildRound({ id: 'r', issue, owner: 'a', draft: { status: 'unsupported', reason: 'No rule supplied.' } });
  assert.equal(unsupported.unsupported, 'No rule supplied.');
  const invalid = structuredClone(draft);
  invalid.readings[0].source = 'Invented text';
  assert.throws(() => validateSpec(invalid, story), /quotation/);
  invalid.readings[0].source = draft.readings[0].source;
  invalid.readings[0].rows[0].when[0].op = 'eval';
  assert.throws(() => validateSpec(invalid, story), /comparison/);
});

test('identical readings result in a confirmation case and no artificial dispute', () => {
  const oneMeaning = { ...draft, readings: [draft.readings[0], draft.readings[0]] };
  const selected = selectCases(validateSpec(oneMeaning, story));
  assert.equal(selected.distinguished, 0);
  assert.equal(selected.readingPairs, 1);
  assert.equal(selected.cases.length, 1);
});

test('blind packet contains no readings, results or actor and approved fixture preserves revision', () => {
  const round = buildRound({ id: 'r', issue, owner: 'a', draft });
  assert.deepEqual(Object.keys(blindCases(round)).sort(),
    ['cases', 'fields', 'issueKey', 'outcomes', 'question', 'revision', 'roundId']);
  const answers = round.cases.map(c => ({ caseId: c.id, outcome: 'charge' }));
  assert.throws(() => validateAnswers(round, [answers[0], answers[0]]), /outcome/);
  assert.throws(() => makeFixture(round, answers.map(a => ({ ...a, outcome: 'unsure' })), 'Decided'), /outcome/);
  assert.equal(canApprove('intruder', round, answers), false);
  assert.equal(canApprove('a', round, undefined), false);
  const fixture = makeFixture(round, answers, 'Decided');
  assert.equal(fixture.revision, issue.revision);
  assert.deepEqual(fixture.cases[0].input, round.cases[0].values);
  assert.equal(fixture.cases[0].expected, 'charge');
});

test('solo checkout round keeps the reader blind, then uses an approved expectation to catch a defect', async () => {
  const call = createDemo();
  assert.equal((await call('load')).state, 'idle');
  const opened = await call('start');
  assert.equal(opened.readers.length, 0);
  const answers = opened.packet.cases.map(c => ({ caseId: c.id, outcome: 'charge' }));
  const revealed = await call('answer', { answers });
  assert.equal(revealed.readers[0].answers[0].outcome, 'free');
  const finished = await call('approve', { answers, note: 'Apply discounts before judging shipping eligibility.' });
  assert.equal(verifyCheckout(finished.fixture, beforeDiscount).every(c => c.pass), false);
  assert.equal(verifyCheckout(finished.fixture, afterDiscount).every(c => c.pass), true);
  const before = await runFixture(finished.fixture, beforeDiscount, 'before');
  const after = await runFixture(finished.fixture, afterDiscount, 'after');
  assert.equal(before.passed, 0);
  assert.equal(after.passed, after.total);
  assert.throws(() => checkRun(finished.fixture, { ...after.report, revision: 'stale' }), /current approved fixture/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemo } from '../web/demo.js';
import { compareRows } from '../web/impact.js';
import { explore, decisionBrief, decisionLookup } from '../src/decision.js';
import { nearestChange, evaluate, validInput, selectCases, validateSpec } from '../src/engine.js';
import { startPractice, practiceView, advancePractice, compareImplementations, sampleImpact } from '../src/practice.js';

test('the hosted practice adapts to a chosen threshold and checks the actual human decision', async () => {
  const session = startPractice('p', 'judge', 85);
  const blind = practiceView(session);
  assert.equal(blind.spec, null);
  assert.equal(blind.packet.cases[0].values.subtotal, 88);
  const answers = [{ caseId: 'case_1', outcome: 'charge' }];
  advancePractice(session, 'answer', { answers });
  const { spec } = practiceView(session);
  assert.equal(sampleImpact(spec, 85).different, 4);
  assert.ok(sampleImpact(spec).valid > 0);
  advancePractice(session, 'approve', { answers, note: 'After discounts.' });
  for (const threshold of [85, undefined]) {
    const results = await compareImplementations(spec, session.fixture, threshold);
    assert.deepEqual(results.map(r => r.passed), [0, 1]);
  }
  assert.throws(() => startPractice('p', 'judge', 0), /threshold/);
});

test('added examples require explicit valid decisions and become available for exact support lookups', async () => {
  const call = createDemo();
  await call('start');
  const answers = [{ caseId: 'case_1', outcome: 'charge' }];
  await call('answer', { answers });
  const add = (input, expected = 'free') => call('approve', { answers, note: 'After coupon.', additional: [{ input, expected }] });
  await assert.rejects(add({ subtotal: 53, discount: 10 }), /different input/);
  await assert.rejects(add({ subtotal: 2, discount: 10 }), /inputs/);
  await assert.rejects(add({ subtotal: 60, discount: 10 }, 'unsure'), /outcome/);
  const { fixture } = await add({ subtotal: 60, discount: 10 });
  assert.equal(fixture.cases.length, 2);
  assert.equal(decisionLookup(fixture, '{"discount":10,"subtotal":60}').example.expected, 'free');
});

async function round() {
  const call = createDemo();
  const blind = await call('start');
  const answers = [{ caseId: 'case_1', outcome: 'charge' }];
  const revealed = await call('answer', { answers });
  const { fixture } = await call('approve', { answers, note: 'Apply the coupon first.' });
  return { blind, revealed, fixture, spec: revealed.spec };
}

test('the blind review hides the rule logic and the explorer separates hypotheses from exact approvals', async () => {
  const { blind, fixture, spec } = await round();
  assert.equal(blind.spec, null);
  const input = { subtotal: 53, discount: 10 };
  const view = explore(spec, input, fixture);
  assert.equal(view.approved, 'charge');
  assert.deepEqual(view.readings.map(r => r.outcome), ['free', 'charge']);
  assert.deepEqual(view.readings[1].changes, [
    { field: 'subtotal', value: 60, result: 'free' }, { field: 'discount', value: 3, result: 'free' }
  ]);
  assert.equal(explore(spec, { ...input, subtotal: 54 }, fixture).approved, null);
  assert.throws(() => explore(spec, { subtotal: 1, discount: 5 }, fixture), /outside/);
});

test('nearest single-field changes agree with exhaustive search on the bounded checkout domain', async () => {
  const { spec } = await round();
  for (const subtotal of [0, 25, 49, 50, 60, 100]) for (const discount of [0, 5, 25]) {
    const input = { subtotal, discount };
    if (!validInput(spec, input)) continue;
    for (const reading of spec.readings) {
      const changes = nearestChange(spec, reading, input);
      for (const f of spec.fields) {
        let min = Infinity;
        for (let n = f.min; n <= f.max; n++) {
          const values = { ...input, [f.id]: n };
          if (validInput(spec, values) && evaluate(reading, values) !== evaluate(reading, input))
            min = Math.min(min, Math.abs(n - input[f.id]));
        }
        const change = changes.find(c => c.field === f.id);
        assert.equal(change ? Math.abs(change.value - input[f.id]) : Infinity, min);
      }
    }
  }
});

test('CSV counts each row once, supports reordered columns and excludes invalid or out-of-range inputs', async () => {
  const { spec } = await round();
  const summary = compareRows(spec, '\uFEFFdiscount,subtotal\r\n10,"53"\r\n10,60\r\n0,49\r\n1,0\r\n,60\r\n5,1.5\r\n50,90\r\n0,10,9');
  assert.deepEqual(summary, { valid: 3, different: 1, skipped: [5,6,7,8,9],
    counts: [{ free: 2, charge: 1 }, { free: 1, charge: 2 }] });
  assert.throws(() => compareRows(spec, 'discount,discount\n1,1'), /headers/);
  assert.throws(() => compareRows(spec, 'discount,subtotal\n' + '0,20\n'.repeat(5001)), /5,000/);
});

test('quoted enum choices, single-reading totals and discrete alternatives work outside checkout', () => {
  const spec = {
    fields: [{ type: 'enum', id: 'status', values: ['closed', 'open, pending'] }],
    outcomes: [{ id: 'route' }, { id: 'archive' }],
    readings: [{ otherwise: 'route', rows: [{ when: [{ left: { field: 'status' }, op: 'eq', right: 'closed' }], then: 'archive' }] }]
  };
  assert.deepEqual(compareRows(spec, 'status\nclosed\n"open, pending"\nunknown').counts, [{ route: 1, archive: 1 }]);
  assert.equal(explore(spec, { status: 'closed' }).readings[0].changes[0].value, 'open, pending');
});

test('single filter rules retain a missing-label case and add a contrasting exclusion without inventing disagreement', () => {
  const story = 'Show files except those tagged archived.';
  const spec = validateSpec({
    status: 'ready', question: 'Should the file appear?',
    fields: [{ id: 'tag', type: 'enum', label: 'Tag', values: ['none', 'archived', 'other'] }],
    outcomes: [{ id: 'show', label: 'Show' }, { id: 'omit', label: 'Omit' }],
    examples: [{ tag: 'none' }],
    readings: [{ assumption: 'Exclude archived files.', source: 'except those tagged archived', otherwise: 'show',
      rows: [{ when: [{ left: { field: 'tag' }, op: 'eq', right: 'archived' }], then: 'omit' }] }]
  }, story);
  const { cases, distinguished } = selectCases(spec);
  assert.deepEqual(cases.map(c => c.values.tag), ['none','archived']);
  assert.equal(distinguished, 0);
});

test('Rovo lookup declines unapproved examples and missing inputs, and reports only imported evidence', async () => {
  const { fixture } = await round();
  assert.equal(decisionLookup(null).status, 'no_current_approval');
  assert.equal(decisionLookup(fixture).status, 'approved_examples');
  for (const value of ['{}','bad', '{"discount":10,"subtotal":"53"}','{"discount":10,"subtotal":53,"email":"x"}'])
    assert.equal(decisionLookup(fixture, value).status, 'invalid_input');
  const unknown = decisionLookup(fixture, '{"discount":10,"subtotal":54}');
  assert.equal(unknown.status, 'needs_review');
  assert.equal(unknown.note, undefined);
  assert.match(unknown.implementationEvidence,/No implementation test report/);
  assert.match(decisionLookup(fixture).implementationEvidence,/status is unknown/);
  const report = { passed: 0, total: 1, implementation: 'checkout-v1', importedAt: '2026-12-15' };
  const result = decisionLookup(fixture, '{"discount":10,"subtotal":53}', report);
  assert.equal(result.status, 'exact_match');
  assert.equal(result.example.expected, 'charge');
  assert.equal(result.importedTest.passed, 0);
  assert.match(result.implementationEvidence,/0 of 1 passed/);
  assert.match(decisionBrief(fixture, report), /0\/1 passed/);
  assert.match(decisionBrief(fixture), /No test report/);
});

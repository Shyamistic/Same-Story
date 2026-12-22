import { blindCases, buildRound, makeFixture, validateAnswers } from './round.js';
import { candidateExamples, evaluate } from './engine.js';
import { runFixture } from './test-results.js';

const story = 'Shoppers get free shipping on orders of at least $50. Merchandise coupons can also be applied at checkout.';
const quote = 'orders of at least $50';
const sample = {
  status: 'ready', question: 'Should this order ship free?',
  fields: [
    { id: 'subtotal', label: 'Merchandise subtotal', type: 'integer', min: 0, max: 100, anchor: 53, unit: 'USD' },
    { id: 'discount', label: 'Coupon discount', type: 'integer', min: 0, max: 25, anchor: 10, unit: 'USD' }
  ],
  outcomes: [{ id: 'free', label: 'Free shipping' }, { id: 'charge', label: 'Charge shipping' }],
  readings: [
    { assumption: 'Measure the subtotal before discounts.', source: quote, otherwise: 'charge',
      rows: [{ when: [{ left: { field: 'subtotal' }, op: 'gte', right: 50 }], then: 'free' }] },
    { assumption: 'Measure the subtotal after discounts.', source: quote, otherwise: 'charge',
      rows: [{ when: [{ left: { field: 'subtotal', minus: 'discount' }, op: 'gte', right: 50 }], then: 'free' }] }
  ],
  constraints: [{ left: { field: 'subtotal' }, op: 'gte', right: { field: 'discount' } }],
  examples: [{ subtotal: 53, discount: 10 }]
};
const issue = { id: '1', key: 'CHECKOUT-1', summary: 'Free shipping with a minimum order', story, revision: 'demo-1' };

export const exampleIssue = issue;

export function startPractice(id, owner, threshold = 50) {
  if (!Number.isInteger(threshold) || threshold < 20 || threshold > 200) throw new Error('Choose a threshold from $20 to $200.');
  const draft = structuredClone(sample);
  const replaceAmount = text => text.replace('$50', '$' + threshold);
  for (const rule of draft.readings) {
    rule.source = replaceAmount(rule.source);
    rule.rows[0].when[0].right = threshold;
  }
  draft.examples[0].subtotal = draft.fields[0].anchor = threshold + 3;
  draft.fields[0].max = threshold * 2;
  const example = { ...issue, story: replaceAmount(story), revision: 'sample-' + threshold };
  return { issue: example, threshold, round: buildRound({ id, owner, issue: example, draft }) };
}

export function advancePractice(session, action, payload) {
  const { round, own, fixture } = session;
  if (action === 'answer' && !own) session.own = validateAnswers(round, payload.answers, { abstain: true });
  if (action === 'approve' && own && !fixture) {
    session.fixture = makeFixture(round, payload.answers, payload.note, undefined, payload.additional);
  }
  return session;
}

export function practiceView({ issue, threshold, round, own, fixture }) {
  const reader = {
    label: 'Sample checkout code', model: 'Before-discount implementation',
    answers: round.cases.map(c => ({
      caseId: c.id, outcome: c.values.subtotal >= threshold ? 'free' : 'charge',
      reason: 'The implementation checks the subtotal before applying coupons.'
    }))
  };
  return {
    state: 'ready', issue, threshold, packet: blindCases(round), stats: round.stats, isOwner: true, readerAvailable: true,
    answered: Boolean(own), own: own ?? null, fixture: fixture ?? null, readers: own ? [reader] : [],
    readings: own ? round.readings : [], spec: own ? round.spec : null, practice: true
  };
}

export function sampleImpact(spec, threshold) {
  const rows = threshold ? [[3,10],[20,5],[-8,2],[0,1],[-1,0],[15,15],[9,10],[35,5],[-15,0],[6,10]]
    .map(([offset, discount]) => ({ subtotal: Math.min(threshold * 2, threshold + offset), discount })) :
    candidateExamples(spec);
  const counts = spec.readings.map(() => Object.fromEntries(spec.outcomes.map(o => [o.id, 0])));
  const orders = [];
  let different = 0;
  for (const input of rows) {
    const results = spec.readings.map(rule => evaluate(rule, input));
    if (threshold) orders.push({...input, before:results[0], after:results[1]});
    results.forEach((result, i) => counts[i][result]++);
    if (new Set(results).size > 1) different++;
  }
  return { valid: rows.length, counts, different, skipped: [], ...(threshold ? {orders} : {}) };
}

export async function compareImplementations(spec, fixture, threshold) {
  if (!fixture) throw new Error('Approve the examples first.');
  const adapters = threshold ? [
    ['Before discounts', input => input.subtotal >= threshold ? 'free' : 'charge'],
    ['After discounts', input => input.subtotal - input.discount >= threshold ? 'free' : 'charge']
  ] : spec.readings.map(rule => [rule.assumption, input => evaluate(rule, input)]);
  return Promise.all(adapters.map(async ([name, fn], index) => {
    const { passed, total, results } = await runFixture(fixture, fn, name);
    return { name, passed, total, results, derived: !threshold && spec.readings[index]?.derived === true };
  }));
}

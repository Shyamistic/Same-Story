import { selectCases, validateSpec, validInput } from './engine.js';

export function shouldReuseRound(current, revision, retry, now = Date.now()) {
  if (!current || current.revision !== revision) return false;
  if (current.state === 'pending' && now - current.startedAt < 180_000) return true;
  return !retry && ['ready', 'unsupported'].includes(current.state);
}

export function buildRound({ id, issue, owner, draft }) {
  const spec = validateSpec(draft, issue.story);
  if (spec.status === 'unsupported') return { unsupported: spec.reason };
  const coverage = selectCases(spec);
  if (!coverage.cases.length) throw new Error('The proposed constraints leave no usable example.');
  const { cases, ...stats } = coverage;
  return {
    id, issueId: issue.id, issueKey: issue.key, revision: issue.revision, owner,
    createdAt: new Date().toISOString(),
    question: spec.question, fields: spec.fields.map(({ id, label, unit }) => ({ id, label, ...(unit ? { unit } : {}) })),
    outcomes: spec.outcomes.map(({ id, label }) => ({ id, label })), cases, stats,
    readings: spec.readings.map(({ assumption, source }) => ({ assumption, source })),
    // Only expose the decision tables after reveal. Old rounds have no spec.
    spec
  };
}

export function blindCases(round) {
  const { id, issueKey, revision, question, fields, cases, outcomes } = round;
  return { roundId: id, issueKey, revision, question, fields, cases, outcomes };
}

export function validateAnswers(round, answers, { abstain = false } = {}) {
  if (!Array.isArray(answers) || answers.length !== round.cases.length) {
    throw new Error('Choose an outcome for each case.');
  }
  const allowed = new Set(round.outcomes.map(o => o.id));
  if (abstain) allowed.add('unsure');
  return round.cases.map(({ id }) => {
    const rows = answers.filter(answer => answer?.caseId === id);
    if (rows.length !== 1 || !allowed.has(rows[0].outcome)) throw new Error('Check the outcome for ' + id + '.');
    return { caseId: id, outcome: rows[0].outcome, reason: String(rows[0].reason ?? '').trim().slice(0, 300) };
  });
}

export function canApprove(actor, round, human) {
  return actor === round.owner && Array.isArray(human);
}

export function makeFixture(round, answers, note, timestamp = new Date().toISOString(), additional = []) {
  const approved = validateAnswers(round, answers);
  const justification = typeof note === 'string' ? note.trim().slice(0, 500) : '';
  if (!justification) throw new Error('Record why these outcomes are correct.');
  if (!Array.isArray(additional) || additional.length > 5) throw new Error('Add up to five extra examples.');
  const cases = round.cases.map(({ id, values }, i) => ({ id, input: values, expected: approved[i].outcome }));
  for (const row of additional) {
    if (!round.spec || !validInput(round.spec, row?.input) || !round.outcomes.some(o => o.id === row.expected)) {
      throw new Error('Check the inputs and outcome of each additional example.');
    }
    if (cases.some(c => round.fields.every(f => c.input[f.id] === row.input[f.id]))) {
      throw new Error('Each example needs a different input.');
    }
    cases.push({ id: 'case_' + (cases.length + 1), input: row.input, expected: row.expected });
  }
  return {
    schemaVersion: 1, issueKey: round.issueKey, revision: round.revision, roundId: round.id,
    approvedAt: timestamp, question: round.question, fields: round.fields, outcomes: round.outcomes,
    note: justification,
    cases
  };
}

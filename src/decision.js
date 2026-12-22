import { evaluate, nearestChange, validInput } from './engine.js';

export function matchApproved(fixture, input) {
  if (!fixture || !input || typeof input !== 'object' || Array.isArray(input)) return null;
  return fixture.cases.find(c => Object.keys(input).length === Object.keys(c.input).length &&
    Object.entries(c.input).every(([key, value]) => Object.hasOwn(input, key) && input[key] === value)) ?? null;
}

export function explore(spec, input, fixture) {
  if (!validInput(spec, input)) throw new Error('This combination falls outside the modeled rule. Check the ranges and constraints.');
  return {
    approved: matchApproved(fixture, input)?.expected ?? null,
    readings: spec.readings.map(r => ({
      outcome: evaluate(r, input), changes: nearestChange(spec, r, input)
    }))
  };
}

// The support agent only has access to published examples, never a proposed rule.
export function decisionLookup(fixture, inputJson, report) {
  if (!fixture) return { status: 'no_current_approval' };
  const { issueKey, revision, approvedAt, question, fields, outcomes, note, cases } = fixture;
  const live=report?.source==='jira-jql';
  const implementationEvidence = live
    ? 'Jira executed label clauses on three control issues at '+report.executedAt+'. Bare clause '+report.baseline.passed+
      '/3 passed. Grouped clause '+report.passed+'/3 passed. Label conditions only. Full production filter untested.'
    : report
    ? 'Imported report only. ' + report.passed + ' of ' + report.total + ' passed. No live execution verified.'
    : 'No implementation test report was imported. Approved examples are policy expectations only. Implementation status is unknown.';
  const evidence = { issueKey, revision, approvedAt, question, fields, outcomes, note, implementationEvidence,
    importedTest: report && !live ? { passed: report.passed, total: report.total, importedAt: report.importedAt } : null,
    jiraExecution:live ? {baseline:report.baseline,grouped:report.implementation,results:report.results} : null };
  if (inputJson == null || inputJson === '') return { status: 'approved_examples', ...evidence, cases };
  let input;
  try {
    if (typeof inputJson !== 'string' || inputJson.length > 2000) throw new Error();
    input = JSON.parse(inputJson);
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || !fields.every(f => Object.hasOwn(input, f.id) &&
        typeof input[f.id] === typeof cases[0].input[f.id])) throw new Error();
  } catch {
    return { status: 'invalid_input', fields, exampleFormat: cases[0].input, implementationEvidence };
  }
  const match = matchApproved(fixture, input);
  if (!match) return { status: 'needs_review', issueKey, revision, fields, implementationEvidence };
  return { status: 'exact_match', ...evidence, example: match };
}

export function decisionBrief(fixture, report, peer) {
  const { issueKey, question, note, fields, outcomes, cases, approvedAt, revision } = fixture;
  return [issueKey + ' • ' + question, note, '',
    ...cases.map((c, i) => (i + 1) + '. ' + fields.map(f => f.label + ' ' + c.input[f.id] +
      (f.unit ? ' ' + f.unit : '')).join(' · ') + ' → ' + outcomes.find(o => o.id === c.expected).label),
    '', 'Approved ' + approvedAt + ' · Revision ' + revision.slice(0, 10),
    ...(peer ? ['Second review · '+peer.status+(peer.reviewedAt?' · '+peer.reviewedAt:'')] : []),
    report?.source==='jira-jql' ? decisionLookup(fixture,null,report).implementationEvidence :
      report ? 'Imported test run · '+report.passed+'/'+report.total+' passed · '+report.implementation+' · Execution unverified' :
      'No test report available for this decision.',
    'Approval covers these examples only.'].join('\n');
}

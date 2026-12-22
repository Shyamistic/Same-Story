import { buildRound, validateAnswers } from './round.js';
import { candidateExamples, evaluate } from './engine.js';

// Single-clause negative label filters. Decline trailing conditions instead of
// guessing how to combine them. Only the captured label enters a JQL literal.
export function labelFilter(issue) {
  const text = (issue.story.startsWith(issue.summary + '\n\n') ?
    issue.story.slice(issue.summary.length) : issue.story).trim();
  const match = /^(?:(?:create|build|write) (?:a )?(?:jira |jql )?filter (?:that |to )?)?(?:show|find|list|return)s? (.{1,160}?)\s+(?:except|excluding|exclude|but not)\s+(?:(?:those|items|issues|ones|the ones) )?(?:tagged(?: with)?|labelled|labeled|with (?:the )?label)\s+["']?([A-Za-z0-9_][A-Za-z0-9_.-]{0,78}[A-Za-z0-9_-]|[A-Za-z0-9_])["']?[.!]?$/i.exec(text);
  if (!match || /\b(?:except|excluding|without|not|or)\b/i.test(match[1])) return null;
  const [, scope, label] = match;
  if (label.length > 60 || scope.length > 150) return null;
  return exclusionClauses(label,scope);
}

export function exclusionClauses(label,scope) {
  if (typeof label!=='string' || label.length>60 || !/^[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_-])?$/i.test(label)) {
    throw Error('Use one label of up to 60 letters, numbers, dots, underscores or hyphens. Start with a letter, number or underscore and omit a trailing dot.');
  }
  const negative = 'labels NOT IN ("' + label + '")';
  return { scope, label, negative, inclusive: '(' + negative + ' OR labels IS EMPTY)' };
}

export function buildLabelCheck(issue, owner, id, filter) {
  const { label, scope, negative, inclusive } = filter;
  const empty = 'No labels';
  const excluded = 'Contains ' + label;
  const other = 'Other labels only';
  const field = 'labels';
  const omit = value => ({ when: [{ left: { field }, op: 'eq', right: value }], then: 'hide' });
  const draft = {
    status: 'ready', question: 'Within ' + scope + ', should this item appear?',
    fields: [{ id: field, label: 'Labels on the item', type: 'enum', values: [empty, excluded, other] }],
    outcomes: [{ id: 'show', label: 'Include in results' }, { id: 'hide', label: 'Exclude from results' }],
    readings: [
      { assumption: negative, source: label, rows: [omit(excluded), omit(empty)], otherwise: 'show' },
      { assumption: inclusive, source: label, rows: [omit(excluded)], otherwise: 'show' }
    ]
  };
  const round = buildRound({ id, issue, owner, draft });
  // Test both controls as well as the minimal distinguishing case.
  round.cases = draft.fields[0].values.map((labels, i) => ({ id: 'case_' + (i + 1), values: { labels } }));
  round.labelFilter = filter;
  const answers = validateAnswers(round, round.cases.map(c => ({
    caseId: c.id, outcome: evaluate(draft.readings[0], c.values),
    reason: c.values.labels === empty ? 'A negative label clause alone drops items with an empty label field.' :
      'The negative clause matches populated labels only when the excluded label is absent.'
  })));
  return { state: 'ready', revision: issue.revision, round, prediction: {
    label: 'JQL simulation', model: negative, answers
  } };
}

// Expand two competing global rules into both possible per-category splits.
// Require evidence that changing the category alone never changes the original
// readings, and that both categories can actually reach the same disputed input.
// This is independent of approvals. No fitting to the expected answers.
export function expandCategoryRules(spec) {
  if (!spec || spec.status !== 'ready' || spec.readings.length !== 2) return spec;
  const [a,b] = spec.readings;
  const categories = spec.fields.filter(f => f.type === 'enum' && f.values.length === 2);
  if (!categories.length || a.rows.length + b.rows.length > 7 ||
      [a,b].some(r => r.rows.some(row => row.when.length >= 6))) return spec;
  const candidates = candidateExamples(spec);
  for (const field of categories) {
    const [first,second] = field.values;
    const groups = new Map();
    for (const input of candidates) {
      const key = JSON.stringify(spec.fields.filter(f => f !== field).map(f => input[f.id]));
      if (!groups.has(key)) groups.set(key, new Map());
      groups.get(key).set(input[field.id], [evaluate(a,input), evaluate(b,input)]);
    }
    const pairs = [...groups.values()].filter(g => g.size === 2);
    if (!pairs.length || pairs.some(g => g.get(first).some((v,i) => v !== g.get(second)[i])) ||
        !pairs.some(g => g.get(first)[0] !== g.get(first)[1])) continue;
    const split = (left, right, leftName, rightName) => {
      const guard = { left: { field: field.id }, op: 'eq', right: first };
      return {
        assumption: 'Category split · ' + first + ' uses rule ' + leftName + ', ' + second + ' uses rule ' + rightName + '.',
        source: left.source, derived: true,
        rows: [...left.rows.map(row => ({ when: [guard, ...row.when], then: row.then })),
          { when: [guard], then: left.otherwise }, ...right.rows],
        otherwise: right.otherwise
      };
    };
    return { ...spec, readings: [a,b,split(a,b,'A','B'),split(b,a,'B','A')] };
  }
  return spec;
}

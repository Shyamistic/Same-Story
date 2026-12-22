const identifier = /^[a-z][a-z0-9_]{0,31}$/;
const operators = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte']);
const maxMagnitude = 1_000_000_000;

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function boundedArray(value, min, max) {
  return Array.isArray(value) && value.length >= min && value.length <= max;
}

function boundedText(value, limit) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
}

function uniqueIds(items) {
  return new Set(items.map(item => item.id)).size === items.length;
}

function validateField(field) {
  requireValue(field && typeof field.id === 'string' && identifier.test(field.id) && boundedText(field.label, 100), 'Invalid case field.');
  if (field.type === 'enum') {
    requireValue(boundedArray(field.values, 2, 6) && field.values.every(value => boundedText(value, 70)) &&
      new Set(field.values).size === field.values.length, 'Invalid choices for ' + field.label);
    return;
  }
  requireValue(field.type === 'integer' &&
    [field.min, field.max, field.anchor].every(n => Number.isSafeInteger(n) && Math.abs(n) <= maxMagnitude) &&
    field.min <= field.anchor && field.anchor <= field.max &&
    (field.unit === undefined || boundedText(field.unit, 45)), 'Invalid numeric field ' + field.label);
}

function validateAtom(atom, fields, expectedType) {
  if (atom && typeof atom === 'object' && !Array.isArray(atom)) {
    const field = fields.get(atom.field);
    requireValue(field && (!expectedType || field.type === expectedType) &&
      (atom.minus === undefined || (field.type === 'integer' && fields.get(atom.minus)?.type === 'integer')),
    'Invalid decision-table field reference.');
    return field.type;
  }
  const type = typeof atom === 'string' ? 'enum' : 'integer';
  requireValue((!expectedType || type === expectedType) &&
    (type === 'enum' ? boundedText(atom, 70) : Number.isSafeInteger(atom) && Math.abs(atom) <= maxMagnitude),
  'Invalid decision-table value.');
  return type;
}

function validateCondition(condition, fields) {
  requireValue(condition && condition.left && typeof condition.left === 'object' &&
    operators.has(condition.op), 'Invalid decision-table comparison.');
  const type = validateAtom(condition.left, fields);
  validateAtom(condition.right, fields, type);
  if (type === 'enum') {
    requireValue(['eq', 'ne'].includes(condition.op), 'Choices only support equality comparisons.');
    if (typeof condition.right === 'string') {
      requireValue(fields.get(condition.left.field).values.includes(condition.right), 'Unknown choice in decision table.');
    }
  }
}

export function validateSpec(spec, story) {
  if (spec?.status === 'unsupported') {
    requireValue(boundedText(spec.reason, 500), 'The model gave no reason for skipping this story.');
    return spec;
  }
  requireValue(spec?.status === 'ready' && boundedText(spec.question, 250) &&
    boundedArray(spec.fields, 1, 4) && boundedArray(spec.outcomes, 2, 6) &&
    boundedArray(spec.readings, 1, 4) && boundedArray(spec.constraints ?? [], 0, 6),
  'The model did not provide a supported decision table.');
  spec.fields.forEach(validateField);
  requireValue(uniqueIds(spec.fields), 'Case fields must have unique IDs.');
  requireValue(spec.outcomes.every(o => o && typeof o.id === 'string' && identifier.test(o.id) && boundedText(o.label, 100)) &&
    uniqueIds(spec.outcomes) && new Set(spec.outcomes.map(o => o.label)).size === spec.outcomes.length &&
    !spec.outcomes.some(o => o.id === 'unsure'), 'Invalid outcomes.');
  const fields = new Map(spec.fields.map(field => [field.id, field]));
  requireValue(boundedArray(spec.examples ?? [], 0, 4), 'Invalid proposed examples.');
  for (const example of spec.examples ?? []) {
    requireValue(validInput(spec, example, false),
    'Proposed example falls outside the case fields.');
  }
  const outcomes = new Set(spec.outcomes.map(o => o.id));
  for (const reading of spec.readings) {
    requireValue(reading && boundedText(reading.assumption, 250) && boundedText(reading.source, 250) &&
      story.includes(reading.source) && outcomes.has(reading.otherwise) && boundedArray(reading.rows, 0, 8),
    'A reading has an invalid outcome or a quotation missing from the story.');
    for (const row of reading.rows) {
      requireValue(row && outcomes.has(row.then) && boundedArray(row.when, 1, 6), 'Invalid decision-table row.');
      row.when.forEach(condition => validateCondition(condition, fields));
    }
  }
  (spec.constraints ?? []).forEach(condition => validateCondition(condition, fields));
  return spec;
}

function atomValue(atom, values) {
  if (typeof atom !== 'object') return atom;
  return atom.minus ? values[atom.field] - values[atom.minus] : values[atom.field];
}

function satisfies({ left, op, right }, values) {
  const a = atomValue(left, values);
  const b = atomValue(right, values);
  switch (op) {
    case 'eq': return a === b;
    case 'ne': return a !== b;
    case 'lt': return a < b;
    case 'lte': return a <= b;
    case 'gt': return a > b;
    case 'gte': return a >= b;
    default: throw new Error('Unsupported comparison.');
  }
}

export function evaluate(reading, values) {
  return reading.rows.find(row => row.when.every(condition => satisfies(condition, values)))?.then ??
    reading.otherwise;
}

export function validInput(spec, values, checkConstraints = true) {
  return !!values && typeof values === 'object' && !Array.isArray(values) &&
    Object.keys(values).length === spec.fields.length &&
    spec.fields.every(f => Object.hasOwn(values, f.id) && (f.type === 'enum' ? f.values.includes(values[f.id]) :
      Number.isSafeInteger(values[f.id]) && values[f.id] >= f.min && values[f.id] <= f.max)) &&
    (!checkConstraints || (spec.constraints ?? []).every(c => satisfies(c, values)));
}

// Along one input axis every comparison is linear, including subtraction on
// both sides. Its truth value can only change at or adjacent to its root.
export function nearestChange(spec, reading, input) {
  if (!validInput(spec, input)) throw new Error('Check the field ranges and constraints.');
  const initial = evaluate(reading, input);
  const tests = [...(spec.constraints ?? []), ...reading.rows.flatMap(row => row.when)];
  return spec.fields.flatMap(field => {
    const id = field.id;
    const at = n => ({ ...input, [id]: n });
    let options = field.values;
    if (field.type === 'integer') {
      const points = new Set([field.min, field.max]);
      for (const { left, right } of tests) {
        if (typeof atomValue(left, input) !== 'number') continue;
        const delta = n => atomValue(left, at(n)) - atomValue(right, at(n));
        const slope = delta(1) - delta(0);
        if (!slope) continue;
        const root = Math.floor(-delta(0) / slope);
        for (const value of [root - 1, root, root + 1]) points.add(value);
      }
      options = [...points].sort((a,b) => Math.abs(a - input[id]) - Math.abs(b - input[id]));
    }
    const changed = options.find(v => validInput(spec, at(v)) && evaluate(reading, at(v)) !== initial);
    return changed === undefined ? [] : [{ field: id, value: changed, result: evaluate(reading, at(changed)) }];
  });
}

export function candidateExamples(spec) {
  const constraints = spec.constraints ?? [];
  const comparisons = [...constraints, ...spec.readings.flatMap(r => r.rows.flatMap(row => row.when))];
  let candidates = [{}];
  for (const field of spec.fields) {
    const constants = comparisons
      .filter(c => c.left.field === field.id && typeof c.right === 'number')
      .map(c => c.left.minus ? c.right + spec.fields.find(f => f.id === c.left.minus).anchor : c.right);
    const boundaries = constants.slice(0, 8).flatMap(n => [n, n - 1, n + 1]);
    const numbers = [field.anchor, ...boundaries, field.min, field.max]
      .filter(n => n >= field.min && n <= field.max);
    const values = field.type === 'enum' ? field.values : [...new Set(numbers)].slice(0, 7);
    candidates = candidates.flatMap(candidate => values.map(value => ({ ...candidate, [field.id]: value })));
  }
  const ordered = [...(spec.examples ?? []), ...candidates];
  const seen = new Set();
  return ordered.filter(values => {
    const key = JSON.stringify(spec.fields.map(f => values[f.id]));
    if (seen.has(key) || !constraints.every(c => satisfies(c, values))) return false;
    seen.add(key);
    return true;
  });
}

export function selectCases(spec) {
  if (spec.status !== 'ready') return null;
  const pairs = spec.readings.flatMap((_, i) => spec.readings.slice(i + 1).map((_, j) => [i, i + j + 1]));
  const candidates = candidateExamples(spec);
  const best = new Map([[0, []]]);
  let covered = 0;
  for (const values of candidates) {
    const results = spec.readings.map(reading => evaluate(reading, values));
    const mask = pairs.reduce((bits, [a, b], i) => results[a] === results[b] ? bits : bits | (1 << i), 0);
    covered |= mask;
    for (const [previous, path] of [...best]) {
      const next = previous | mask;
      if (!best.has(next) || best.get(next).length > path.length + 1) {
        best.set(next, [...path, values]);
      }
    }
  }
  const selected = covered ? best.get(covered) : candidates.slice(0, 1);
  // For a single clear rule there is no pair to distinguish. Also test the
  // opposite outcome if reachable, preferring a one-field counterexample.
  if (spec.readings.length === 1 && selected.length) {
    const rule = spec.readings[0];
    const initial = evaluate(rule, selected[0]);
    const contrasts = candidates.filter(c => evaluate(rule, c) !== initial);
    const distance = c => spec.fields.filter(f => c[f.id] !== selected[0][f.id]).length;
    contrasts.sort((a, b) => distance(a) - distance(b));
    if (contrasts.length) selected.push(contrasts[0]);
  }
  return {
    cases: selected.map((values, i) => ({ id: 'case_' + (i + 1), values })),
    candidateCount: candidates.length,
    distinguished: pairs.filter((_, i) => covered & (1 << i)).length,
    readingPairs: pairs.length
  };
}

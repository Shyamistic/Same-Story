import { validInput, evaluate } from '../src/engine.js';

// One record per line. Support escaped quotes and commas inside quoted cells.
// Never guess values, units, missing columns or numeric precision.
function csvRow(line) {
  const values = [];
  const cell = /(?:"((?:[^"]|"")*)"|([^",]*))(,|$)/y;
  while (true) {
    const match = cell.exec(line);
    if (!match || values.length >= 4) return null;
    values.push(match[1] === undefined ? match[2].trim() : match[1].replaceAll('""', '"'));
    if (!match[3]) return values;
  }
}

export function compareRows(spec, source) {
  if (typeof source !== 'string' || source.length > 500000) throw new Error('Choose a CSV up to 500 KB.');
  const [header, ...lines] = source.replace(/^\uFEFF/, '').trimEnd().split(/\r\n?|\n/);
  if (!lines.length || lines.length > 5000) throw new Error('Include 1 to 5,000 data rows, one per line.');
  const keys = csvRow(header);
  if (keys?.length !== spec.fields.length || !spec.fields.every(f => keys.includes(f.id)))
    throw new Error('Use only these column headers — ' + spec.fields.map(f => f.id).join(', '));
  const counts = spec.readings.map(() => Object.fromEntries(spec.outcomes.map(o => [o.id, 0])));
  let different = 0;
  let valid = 0;
  const skipped = [];
  for (const [i, line] of lines.entries()) {
    const cells = csvRow(line);
    const input = {};
    if (cells?.length === keys.length) {
      for (const f of spec.fields) {
        const value = cells[keys.indexOf(f.id)];
        input[f.id] = f.type === 'enum' ? value : /^-?\d+$/.test(value) ? Number(value) : NaN;
      }
    }
    if (!validInput(spec, input)) {
      skipped.push(i + 2);
      continue;
    }
    const outcomes = spec.readings.map(r => evaluate(r, input));
    outcomes.forEach((outcome, j) => counts[j][outcome]++);
    if (new Set(outcomes).size > 1) different++;
    valid++;
  }
  return { valid, skipped, different, counts };
}

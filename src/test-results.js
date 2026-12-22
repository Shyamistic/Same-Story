export function checkRun(fixture, report) {
  if (!fixture || report?.schemaVersion !== 1 || report.issueKey !== fixture.issueKey ||
    report.revision !== fixture.revision || report.roundId !== fixture.roundId) {
    throw new Error('The test run does not match the current approved fixture.');
  }
  if (typeof report.implementation !== 'string' || !report.implementation.trim() ||
    !Array.isArray(report.cases) || report.cases.length !== fixture.cases.length) {
    throw new Error('The test run is missing an implementation or case results.');
  }
  const outcomes = new Set(fixture.outcomes.map(outcome => outcome.id));
  const results = fixture.cases.map(c => {
    const matches = report.cases.filter(result => result?.id === c.id);
    if (matches.length !== 1 || !outcomes.has(matches[0].actual)) {
      throw new Error('The test run has a missing or invalid outcome for ' + c.id + '.');
    }
    return { id: c.id, expected: c.expected, actual: matches[0].actual, pass: matches[0].actual === c.expected };
  });
  return { implementation: report.implementation.trim().slice(0, 120), results,
    passed: results.filter(c => c.pass).length, total: results.length };
}

export async function runFixture(fixture, adapter, implementation) {
  if (fixture?.schemaVersion !== 1 || !Array.isArray(fixture.cases) || !fixture.cases.length ||
    typeof adapter !== 'function') throw new Error('Provide an approved fixture and an adapter function.');
  const cases = [];
  for (const c of fixture.cases) {
    const actual = await adapter(structuredClone(c.input));
    cases.push({ id: c.id, actual });
  }
  const { issueKey, revision, roundId } = fixture;
  const report = { schemaVersion: 1, issueKey, revision, roundId, implementation, cases };
  return { report, ...checkRun(fixture, report) };
}

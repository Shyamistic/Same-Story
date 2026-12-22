import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runFixture } from '../src/test-results.js';

const [fixtureFile, adapterFile, implementation, reportFile] = process.argv.slice(2);
try {
  if (!fixtureFile || !adapterFile || !implementation || !reportFile) {
    throw new Error('Usage: npm run run:fixture -- <fixture.json> <adapter.mjs> <implementation-name> <report.json>');
  }
  const fixture = JSON.parse(await readFile(fixtureFile, 'utf8'));
  const adapter = await import(pathToFileURL(path.resolve(adapterFile)).href);
  const { report, results, passed, total } = await runFixture(fixture, adapter.default, implementation);
  await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.table(results);
  process.exitCode = passed === total ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

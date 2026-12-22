import { readFile } from 'node:fs/promises';
import { afterDiscount, beforeDiscount, verifyCheckout } from './checkout.js';

const [file, implementation = 'after'] = process.argv.slice(2);
if (!file || !['before', 'after'].includes(implementation)) {
  console.error('Usage: npm run demo:checkout -- <fixture.json> before|after');
  process.exitCode = 2;
} else {
  try {
    const fixture = JSON.parse(await readFile(file, 'utf8'));
    const results = verifyCheckout(fixture, implementation === 'before' ? beforeDiscount : afterDiscount);
    console.table(results);
    process.exitCode = results.some(result => !result.pass) ? 1 : 0;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

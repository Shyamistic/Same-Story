import { startPractice, practiceView, exampleIssue, advancePractice, compareImplementations, sampleImpact } from '../src/practice.js';

export function createDemo() {
  let session;
  return async (action, payload = {}) => {
    if (action === 'start') session = startPractice('demo-checkout', 'demo', payload.threshold);
    if (!session) return { state: 'idle', issue: exampleIssue };
    if (action === 'compareRules') return compareImplementations(session.round.spec, session.fixture, session.threshold);
    if (action === 'sampleImpact') return sampleImpact(session.round.spec, session.threshold);
    return practiceView(advancePractice(session, action, payload));
  };
}

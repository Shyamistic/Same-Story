import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startPractice, practiceView, advancePractice, sampleImpact, compareImplementations} from '../src/practice.js';
import {checkRun, runFixture} from '../src/test-results.js';
import {exclusionClauses, buildLabelCheck} from '../src/policy.js';
import {labelPreview, liveLabelReport} from '../src/evidence.js';
import {makeFixture} from '../src/round.js';
import {queueBrief,queueResult} from '../web/queue.js';
import {previewResult} from '../web/rollout.js';
import {boundaryOrders,orderTable} from '../web/workbench.js';

test('approve below, at and above $75 and reject an always-charge checkout', async () => {
  const s = startPractice('four-orders', 'tester', 75);
  const {packet, readers} = practiceView(s);
  assert.deepEqual(readers, []);
  assert.deepEqual(packet.cases.map(c => c.values), [{subtotal:78, discount:10}]);
  const answers = [{caseId:packet.cases[0].id, outcome:'charge'}];
  advancePractice(s, 'answer', {answers});
  const {spec} = practiceView(s);
  const preview = sampleImpact(spec, 75);
  assert.deepEqual([preview.valid, preview.different], [10,4]);
  assert.equal(preview.orders.filter(o=>o.before!==o.after).length,4);
  assert.equal((orderTable(preview.orders).match(/<tr><td>/g)||[]).length,10);
  const inputs=boundaryOrders(practiceView(s));
  assert.deepEqual(inputs.map(o=>o.subtotal-o.discount),[74,75,76]);
  advancePractice(s, 'approve', {
    answers, note:'Apply coupon before threshold.',
    additional:inputs.map((input,i)=>({input,expected:['charge','free','free'][i]}))
  });
  const [before,after] = await compareImplementations(spec, s.fixture, 75);
  assert.deepEqual(boundaryOrders(practiceView(s)),[]);
  assert.deepEqual(before.results.map(r=>r.pass), [false,false,true,true]);
  assert.deepEqual(after.results.map(r=>r.pass), [true,true,true,true]);
  const constant = await runFixture(s.fixture, ()=>'charge', 'Always charge');
  assert.equal(constant.passed, 2);
  for (const field of ['issueKey','roundId','revision']) {
    assert.throws(()=>checkRun(s.fixture, {...constant.report,[field]:'another'}), /does not match/);
  }
});

test('three fixed Jira responses distinguish issue counts from scores and preserve the snapshot', () => {
  const rule = exclusionClauses('automated','all work items');
  const items = [1,2,3].map(id => ({id,key:'OPS-'+id}));
  // Simulated Jira matches for empty, automated and manual. No Jira requests.
  const matches = [[1,2,3],[1],[2],[2,3],[3],[1,3]].map(matchedIssues=>({matchedIssues}));
  const result = {...labelPreview(rule,'OPS',items,matches),label:rule.label,negative:rule.negative,withEmpty:rule.inclusive};
  const saved = structuredClone(result);
  assert.deepEqual([result.original,result.inclusive,result.added], [1,2,['OPS-1']]);
  assert.match(queueBrief(result,true), /OR labels IS EMPTY/);
  assert.doesNotMatch(queueBrief(result,false), /OR labels IS EMPTY/);
  assert.deepEqual(result,saved);
  const issue = {key:'OPS-4',revision:'rev1',story:'Show all work items excluding those labeled automated.'};
  const {round} = buildLabelCheck(issue,'tester','first-try',rule);
  for (const keep of [true,false]) {
    const answers = round.cases.map(({id,values}) => ({
      caseId:id, outcome:values.labels === 'Other labels only' || (keep && values.labels === 'No labels') ? 'show' : 'hide'
    }));
    const fixture = makeFixture(round,answers,'Testing queue membership');
    const report = liveLabelReport(fixture,rule,[1,2,3],matches);
    assert.deepEqual([report.baseline.passed,report.passed],keep ? [2,3] : [3,2]);
    assert.equal(report.revision,fixture.revision);
    assert.equal(report.roundId,fixture.roundId);
  }
});

test('a tie across 50 labeled items cannot justify a recommendation about unlabeled work', () => {
  const ids = Array.from({length:50}, (_,i)=>i+1);
  const items = ids.map(id=>({id,key:'OPS-'+id}));
  const matches = [ids,[],[],ids,ids,ids].map(matchedIssues=>({matchedIssues}));
  const result = labelPreview(exclusionClauses('automated','OPS'),'OPS',items,matches);
  assert.deepEqual([result.original,result.inclusive,result.confirmsEmpty],[50,50,false]);
  for (const keep of [true,false]) assert.match(queueBrief(result,keep), /No recommendation/);
  const page={...result,hasMore:true};
  for (const html of [queueResult(page,true),previewResult(page,{})]) {
    assert.match(html,/50-item limit reached.*Jira has more items/);
    assert.match(html,/Untested · No labels · Contains automated/);
    assert.ok(html.indexOf('Untested')<html.indexOf('<progress'));
    assert.doesNotMatch(html,/Matches your choice/);
  }
  assert.match(queueBrief(page,true),/Older results were not checked/);
  assert.doesNotMatch(queueBrief(result,true),/Jira has more items/);
});

test('three unlabeled items only support the empty-label decision',()=>{
  const ids=[1,2,3], rule=exclusionClauses('automated','OPS');
  const r=labelPreview(rule,'OPS',ids.map(id=>({id,key:'OPS-'+id})),
    [ids,ids,[],[],[],ids].map(matchedIssues=>({matchedIssues})));
  const result={...r,label:rule.label,negative:rule.negative,withEmpty:rule.inclusive};
  assert.deepEqual([result.original,result.inclusive],[0,3]);
  for (const keep of [true,false]) {
    const html=queueResult(result,keep);
    assert.match(html,/Untested · Contains automated · Other labels only/);
    assert.match(html,/Matches your choice for empty labels/);
    assert.ok(html.indexOf('Untested')<html.indexOf('<progress'));
  }
});

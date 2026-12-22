import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLabelCheck, expandCategoryRules, labelFilter } from '../src/policy.js';
import { evaluate, selectCases, validateSpec } from '../src/engine.js';
import { makeFixture } from '../src/round.js';
import { compareImplementations } from '../src/practice.js';

test('label exclusion preserves empty and unrelated records and distinguishes the bare clause', async () => {
  const summary = 'Check exclusions';
  const issue = { id:'1', key:'T-1', summary, revision:'one', story:summary + '\n\nCreate a Jira filter that shows all test cases in project MCAL except the ones tagged LDRA_Automation.' };
  const filter = labelFilter(issue);
  assert.equal(filter.label, 'LDRA_Automation');
  const {round,prediction} = buildLabelCheck(issue,'owner','id',filter);
  assert.deepEqual(prediction.answers.map(a=>a.outcome), ['hide','hide','show']);
  const answers = round.cases.map((c,i)=>({caseId:c.id,outcome:i===1?'hide':'show'}));
  const fixture = makeFixture(round,answers,'Exclude only tagged records.');
  const scores = await compareImplementations(round.spec, fixture);
  assert.deepEqual(scores.map(r=>r.passed), [2,3]);
  assert.match(scores[1].name,/OR labels IS EMPTY/);
  assert.equal(expandCategoryRules(round.spec),round.spec);
});

test('unrelated stories, untrusted fragments and additional conditions cannot become executable clauses', () => {
  const story = 'List support tickets excluding those tagged hold-2';
  assert.equal(labelFilter({story}).label,'hold-2');
  for (const text of ['Refresh the website',story+' OR project = ABC', story+' and closed',story+'")', 'Show items except those tagged A except those tagged B']) {
    assert.equal(labelFilter({story:text}),null);
  }
});

test('category split is generated before approval and handles independent start and end dates', async () => {
  const source='date applies';
  const draft = {
    status:'ready',question:'Applies?',
    fields:[{id:'kind',label:'Kind',type:'enum',values:['voucher','promotion']},
      {id:'day',label:'Day',type:'enum',values:['before','on','after']}],
    outcomes:[{id:'yes',label:'Yes'},{id:'no',label:'No'}],
    readings:[['before','on'],['before']].map((days,i)=>({
      source, assumption:i?'exclusive':'inclusive',otherwise:'no',
      rows:days.map(day=>({then:'yes',when:[{left:{field:'day'},op:'eq',right:day}]}))
    }))
  };
  const spec=validateSpec(expandCategoryRules(draft),source);
  assert.equal(draft.readings.length,2);
  assert.equal(spec.readings.length,4);
  const { cases, distinguished }=selectCases(spec);
  assert.equal(distinguished,6);
  assert.deepEqual(cases.map(c=>c.values.day),['on','on']);
  const fixture={schemaVersion:1,issueKey:'TEST-2',revision:'one',roundId:'r',outcomes:spec.outcomes,
    cases:cases.map(c=>({id:c.id,input:c.values,expected:c.values.kind==='voucher'?'no':'yes'}))};
  const results=await compareImplementations(spec,fixture);
  assert.deepEqual(results.map(r=>r.passed),[1,1,0,2]);
  for (const kind of ['voucher','promotion']) {
    assert.equal(evaluate(spec.readings[3],{kind,day:'before'}),'yes');
    assert.equal(evaluate(spec.readings[3],{kind,day:'after'}),'no');
  }
  assert.equal(expandCategoryRules(spec),spec);
  const limited={...draft,constraints:[{left:{field:'kind'},op:'eq',right:'voucher'}]};
  assert.equal(expandCategoryRules(limited),limited);
});

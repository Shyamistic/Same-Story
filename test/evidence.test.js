import test from 'node:test';
import assert from 'node:assert/strict';
import {comparePolicies,policyRows,secondReview,reviewSummary,liveLabelReport,labelPreview} from '../src/evidence.js';
import {buildLabelCheck,labelFilter,exclusionClauses} from '../src/policy.js';
import {queueResult,queueBrief} from '../web/queue.js';
import {decisionLookup, decisionBrief} from '../src/decision.js';
import {makeFixture,blindCases} from '../src/round.js';
import {reviewStatus} from '../src/review.js';
import {approvalPreview,previewResult} from '../web/rollout.js';
import {supportAnswer,supportForm} from '../web/support.js';
const issue={id:'5',key:'OPS-5',revision:'rev1',summary:'Example',story:'Show all test cases in project MCAL except those labeled LDRA_Automation.'};
const filter=labelFilter(issue);
const {round,prediction}=buildLabelCheck(issue,'owner','one',filter);
const answers=prediction.answers.map((a,i)=>({...a,outcome:i===0?'show':a.outcome}));
const fixture=makeFixture(round,answers,'Include empty');
const proposed=makeFixture({...round,issueKey:'OPS-6'},prediction.answers,'Exclude empty');
const compare=(f=proposed,scope=filter)=>comparePolicies([...policyRows(fixture,filter),...policyRows(f,scope,'Proposed')]);
test('conflict pinpoints only the empty-label input and distinguishes proposal from decision',()=>{
  const result=compare();
  assert.equal(result.shared,3);
  assert.equal(result.total,1);
  assert.match(result.conflicts[0].input,/No labels/);
  assert.equal(result.conflicts[0].right.kind,'Proposed');
  assert.equal(compare(fixture).total,0);
  assert.equal(compare({...fixture,issueKey:'OPS-7'}).shared,3);
  assert.equal(compare({...fixture,issueKey:'OPS-7'}).total,0);
});
test('different label, scope, units, outcome vocabulary and missing controls do not imply agreement',()=>{
  for(const result of [compare(proposed,{...filter,label:'different'}),compare(proposed,{...filter,scope:'HR'}),
    compare({...proposed,fields:[{...proposed.fields[0],unit:'USD'}]}),compare({...proposed,outcomes:[{id:'show',label:'Red'},{id:'hide',label:'Blue'}]})])
    assert.equal(result.shared,0);
});
test('a reviewer must be distinct, meet the approval revision and choose each case exactly once',()=>{
  const verify=(actor,a=answers,f=fixture)=>secondReview(round,f,actor,a);
  assert.throws(()=>verify('owner'));
  assert.throws(()=>verify('other',answers,{...fixture,revision:'old'}));
  assert.throws(()=>verify('other',[answers[0],answers[0],answers[1]]));
  assert.equal(reviewSummary(verify('other')).differences.length,0);
  assert.equal(reviewSummary(verify('other',prediction.answers)).differences.length,1);
  assert.equal(reviewSummary(verify('other')).actor,undefined);
  const result=verify('other');
  assert.equal('name' in result,false);
  assert.equal(reviewSummary({...result,name:'Stale profile'}).name,'Jira reviewer');
  assert.equal(reviewSummary(result,'Current profile').name,'Current profile');
});
const matches=[[1,2,3],[1],[2],[2,3],[3],[1,3]].map(matchedIssues=>({matchedIssues}));
test('Jira result sets map by label state rather than issue order, with baseline retained',()=>{
  const report=liveLabelReport(fixture,filter,[3,1,2],matches);
  assert.equal(report.passed,3);
  assert.equal(report.baseline.passed,2);
  assert.equal(decisionLookup(fixture,null,report).importedTest,null);
  assert.match(decisionLookup(fixture,null,report).implementationEvidence,/Jira executed/);
  assert.equal(liveLabelReport(proposed,filter,[1,2,3],matches).passed,2);
});
test('incomplete, hidden and invalid controls never produce a passing report',()=>{
  for(const rows of [matches.slice(0,5),[{matchedIssues:[1,2]},...matches.slice(1)],
    matches.map((r,i)=>i===2?{matchedIssues:[]}:r),matches.map((r,i)=>i===4?{...r,errors:['invalid']}:r)])
    assert.throws(()=>liveLabelReport(fixture,filter,[1,2,3],rows));
});

const items=[3,1,2].map(id=>({id:String(id),key:'OPS-'+id,fields:{summary:'never return this'}}));
test('opposite intents use identical live evidence and a key-free brief',()=>{
  const r={...labelPreview(filter,'OPS',items,matches),negative:filter.negative,withEmpty:filter.inclusive,label:filter.label};
  assert.equal(r.consistent,true);
  assert.deepEqual(r.groups.map(g=>[g.total,g.original,g.inclusive]),[[1,0,1],[1,0,0],[1,1,1]]);
  assert.match(queueBrief(r,true),/No labels — 1 of 1 included/);
  assert.match(queueBrief(r,false),/No labels — 0 of 1 included/);
  assert.doesNotMatch(queueBrief(r,true),/OPS-\d|never return/);
  assert.match(queueResult(r,true),/Try leaving out unlabeled work/);
});
test('an incorrect target result with a correct empty-label delta cannot be recommended',()=>{
  const bad=matches.map((r,i)=>i===4?{matchedIssues:[2,3]}:i===5?{matchedIssues:[1,2,3]}:r);
  const r={...labelPreview(filter,'OPS',items,bad),negative:filter.negative,withEmpty:filter.inclusive,label:filter.label};
  assert.equal(r.consistent,false);
  assert.equal(r.confirmsEmpty,false);
  assert.match(queueBrief(r,true),/No recommendation/);
  assert.doesNotMatch(queueResult(r,true),/Matches your choice/);
});
test('project rehearsal accepts a single label, never free-form JQL',()=>{
  for(const bad of ['','"', 'a b','x) OR key=OPS-1','hi.',null,'x'.repeat(61)])assert.throws(()=>exclusionClauses(bad,'OPS'));
  assert.equal(exclusionClauses(filter.label,'OPS').inclusive,filter.inclusive);
});
test('the recommended clause depends on intent and the live empty-label witness',()=>{
  const data={...labelPreview(filter,'OPS',items,matches),negative:filter.negative,withEmpty:filter.inclusive,label:filter.label};
  assert.equal(data.confirmsEmpty,true);
  assert.match(queueResult(data,true),/chosen"><div|chosen">\s*<div class="queue-line"><b>Include empty/);
  assert.match(queueResult(data,false),/as requested/);
  assert.doesNotMatch(queueResult({...data,confirmsEmpty:false,added:[]},false),/Matches your choice/);
  assert.match(queueResult({...data,controls:[]},true),/exclusion remains untested/);
});
test('recent preview uses actual Jira matches and only offers verified controls to the owner',()=>{
  const result=labelPreview(filter,'OPS',items,matches);
  assert.deepEqual(result.added,['OPS-1']);
  assert.deepEqual(result.removed,[]);
  assert.equal(result.original,1);
  assert.equal(result.inclusive,2);
  assert.equal(result.controls[0].label,'Other labels only');
  assert.doesNotMatch(JSON.stringify(result),/never return/);
  assert.match(previewResult(result,{fixture,isOwner:true}),/fill-controls/);
  assert.doesNotMatch(previewResult(result,{fixture,isOwner:false}),/fill-controls/);
  const partial=labelPreview(filter,'OPS',items,matches.map((m,i)=>i===2?{matchedIssues:[]}:m));
  assert.doesNotMatch(previewResult(partial,{fixture,isOwner:true}),/fill-controls/);
});
test('mixed projects, stale access and unexpected Jira IDs fail closed',()=>{
  assert.throws(()=>labelPreview(filter,'HR',items,matches));
  for (const ids of [[1,2],[1,2,3,4]]) {
    assert.throws(()=>labelPreview(filter,'OPS',items,[{matchedIssues:ids},...matches.slice(1)]));
  }
});
test('a passing alternative never masks a failed baseline in the dashboard or brief',()=>{
  const report=liveLabelReport(fixture,filter,[3,1,2],matches);
  const status=reviewStatus('rev1',{state:'ready',revision:'rev1'},fixture,null,report);
  assert.equal(status.needsReview,true);
  assert.match(status.test,/Original 2\/3.*Empty check 3\/3/);
  const brief=decisionBrief(fixture,report,reviewSummary(null));
  assert.match(brief,/Awaiting second reviewer/);
  assert.match(brief,/2\/3.*3\/3.*untested/);
});
test('private approval preview scans the edited choices and escapes the note',()=>{
  const state={packet:blindCases(round),spec:round.spec,filter,proposal:fixture};
  const rows=[...policyRows(fixture,filter),...policyRows(proposed,filter,'Proposed')];
  const preview=approvalPreview(state,{answers,note:'Include empty'},rows);
  assert.match(preview,/1 potential policy conflict/);
  assert.match(preview,/confirm-approval" disabled/);
  const edited=approvalPreview(state,{answers:prediction.answers,note:'<draft>'},rows);
  assert.match(edited,/differs from your shared proposal/);
  assert.match(edited,/&lt;draft&gt;/);
  assert.doesNotMatch(edited,/review-conflict/);
});
test('support checks exact examples, filters conflicts to the input and refuses stale decisions',()=>{
  const row={key:fixture.issueKey,approved:true,approvedAt:fixture.approvedAt,policy:policyRows(fixture,filter),
    lookup:{roundId:fixture.roundId,fields:round.spec.fields,examples:fixture.cases}};
  const rows=[row,{key:proposed.issueKey,policy:policyRows(proposed,filter,'Proposed')}];
  assert.match(supportForm(row),/No labels/);
  const answer=(labels,id=fixture.roundId)=>supportAnswer(rows,row.key,id,{labels});
  assert.match(answer('No labels'),/Review before using/);
  assert.match(answer('Other labels only'),/Exact approved example/);
  assert.doesNotMatch(answer('Other labels only'),/OPS-6/);
  assert.match(answer('unseen'),/No approved answer/);
  assert.match(answer('No labels','old'),/decision changed/);
  row.lookup.examples=fixture.cases.map(c=>({...c,disputed:true}));
  assert.match(answer('Other labels only'),/reviewer disagrees/);
});
test('Finance choices keep exact policy values behind readable display labels',()=>{
  const form=supportForm({policy:[{question:'Count this seat?'}],lookup:{
    fields:[{type:'enum',label:'Seat status',values:['invited_accepted','revoked']}]
  }});
  assert.match(form,/value="invited_accepted">Invited · accepted</);
});

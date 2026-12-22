import test from 'node:test';
import assert from 'node:assert/strict';
import { exposure, criteria, compareDecisions, publishOnce, reviewStatus } from '../src/review.js';
import { getBudget, setLimit, metered } from '../src/budget.js';
import { makeScenario, readScenario } from '../src/review.js';

const fixture = {
  issueKey:'OPS-8',revision:'a45bb',roundId:'123',approvedAt:'2026-12-18T17:00:00Z',
  question:'Is the ticket included?',note:'Keep unlabeled items.',
  fields:[{id:'labels',label:'Labels'}],outcomes:[{id:'yes',label:'Include'},{id:'no',label:'Exclude'}],
  cases:[{id:'first', input:{labels:'None'},expected:'yes'}]
};

function memory() {
  const data=new Map();
  return {
    async get(key){return data.get(key);},
    async set(key,value,options){
      if (options?.keyPolicy==='FAIL_IF_EXISTS' && data.has(key)) throw Error('Already exists');
      data.set(key,value);
    },
    async delete(key){data.delete(key);}
  };
}

test('calculator keeps fractional percentages and rejects invalid or missing inputs',()=>{
  assert.deepEqual(exposure({volume:'5000',rate:'4',cost:'12.50'}),{affected:200,monthly:2500});
  assert.deepEqual(exposure({volume:100,rate:'0.25',cost:'0.10'}),{affected:0.25,monthly:0.03});
  for (const rate of ['',101,-1,'NaN','0.001']) assert.throws(()=>exposure({volume:100,rate,cost:5}));
});

test('Rovo can only retrieve a complete, current estimate for its owner during the 15-minute window',()=>{
  const values={volume:'5000',rate:'4',cost:'12.50',currency:'USD'};
  const saved=makeScenario(values,'user',fixture,0);
  assert.equal(readScenario(saved,'user',fixture,899999).monthly,2500);
  for (const denied of [readScenario(null),readScenario(saved,'user',fixture,900000),
    readScenario(saved,'someone',fixture,1),readScenario(saved,'user',{...fixture,revision:'other'},1),
    readScenario(saved,'user',{...fixture,roundId:'other'},1)]) {
    assert.equal(denied.status,'scenario_unavailable');
    assert.equal(denied.monthly,undefined);
  }
  assert.throws(()=>makeScenario({...values,rate:undefined},'user',fixture));
});

test('criteria are computed from the approved fixture, sent once even for overlapping requests',async()=>{
  const store=memory();
  let sent=0;
  const send=async body=>{
    sent++;
    assert.deepEqual(body.content.map(p=>p.content[0].text),criteria(fixture));
    return {ok:true,json:async()=>({id:567})};
  };
  const outcomes=await Promise.allSettled([publishOnce(store,fixture,send),publishOnce(store,fixture,send)]);
  assert.ok(outcomes.some(o=>o.status==='fulfilled'));
  assert.equal((await publishOnce(store,fixture,send)).id,'567');
  assert.equal(sent,1);
});

test('ambiguous network failure prevents blind comment retries, explicit permission denial allows a later retry',async()=>{
  const store=memory();
  await assert.rejects(publishOnce(store,fixture,async()=>({ok:false,status:403})),/permission/);
  await assert.rejects(publishOnce(store,fixture,async()=>{throw Error('disconnected');}),/disconnected/);
  await assert.rejects(publishOnce(store,fixture,async()=>assert.fail()),/pending/);
});

test('revision comparison uses named inputs, not generated case IDs, and respects units',()=>{
  const next=structuredClone(fixture);
  next.cases[0].id='new';
  next.cases[0].expected='no';
  next.cases.push({id:'first',input:{labels:'red'},expected:'yes'});
  assert.deepEqual(compareDecisions(fixture,next).map(c=>c.status),['Changed','Added']);
  next.fields[0].unit='percent';
  assert.deepEqual(compareDecisions(fixture,next).map(c=>c.status),['Added','Added','Removed']);
});

test('dashboard never exposes private answers and distinguishes stale, disputed and untested decisions',()=>{
  const job={state:'ready',revision:'r',prediction:{answers:[{caseId:'first',outcome:'no'}]}};
  const human={answers:[{caseId:'first',outcome:'yes'}]};
  assert.equal(reviewStatus('r',job).stage,'Awaiting answers');
  assert.deepEqual(reviewStatus('r',job,null,human),{stage:'Unresolved',needsReview:true,disagreement:true});
  assert.equal(reviewStatus('r',job,fixture,human).untested,true);
  assert.equal(reviewStatus('r',job,fixture,human,{passed:0,total:1}).failed,true);
  assert.equal(reviewStatus('other',job,fixture).stage,'Story edited');
});

test('concurrent model calls respect a hard daily ceiling, failed attempts, pause and UTC reset',async()=>{
  const store=memory(), day=new Date('2026-12-18T23:59:00Z');
  await setLimit(store,2);
  let calls=0;
  await Promise.allSettled(Array.from({length:10},()=>metered(store,()=>{calls++;throw Error('service failure');},day)));
  assert.equal(calls,2);
  assert.equal((await getBudget(store,day)).remaining,0);
  assert.equal((await getBudget(store,new Date('2026-12-19T00:01:00Z'))).remaining,2);
  await setLimit(store,0);
  await assert.rejects(metered(store,()=>assert.fail(),day),/Daily Forge/);
  await assert.rejects(setLimit(store,31));
  await assert.rejects(setLimit(store,7));
  await store.set('model-call-limit',30);
  assert.equal((await getBudget(store,day)).limit,6);
});

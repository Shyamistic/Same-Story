// Offline check of the interpreter, independent of Jira search or the LLM.
import assert from 'node:assert/strict';
import {labelPreview} from '../src/evidence.js';
import {exclusionClauses} from '../src/policy.js';
import {queueBrief} from '../web/queue.js';
const rule=exclusionClauses('automated','OPS');
let samples=0,choices=0,corruptions=0,noEmpty=0,full=0;
for (let empty=0;empty<=3;empty++) for(let tag=0;tag<=3;tag++) for(let other=0;other<=3;other++){
  if(empty+tag+other===0)continue;
  samples++;
  if(!empty) noEmpty++;
  if(empty&&tag&&other) full++;
  const labels=[...Array(empty).fill([]),...Array(tag).fill(['automated','review']),...Array(other).fill(['review'])];
  const items=labels.map((_,i)=>({id:i+1,key:'OPS-'+(i+1)}));
  const rows=[()=>true,l=>!l.length,l=>l.includes('automated'),l=>!!l.length,
    l=>l.length&&!l.includes('automated'),l=>!l.includes('automated')].map(test=>({
    matchedIssues:items.filter(({id})=>test(labels[id-1])).map(x=>x.id)
  }));
  const result=labelPreview(rule,'OPS',items.toReversed(),rows);
  assert.equal(result.original,other);
  assert.equal(result.inclusive,empty+other);
  assert.equal(result.confirmsEmpty,empty>0);
  for(const keep of [true,false]){
    const brief=queueBrief({...result,negative:rule.negative,withEmpty:rule.inclusive,label:rule.label},keep);
    assert.ok(brief.includes(empty?(keep?rule.inclusive:rule.negative):'No recommendation'));
    assert.equal(brief.includes('IS EMPTY'),keep&&empty>0);
    assert.doesNotMatch(brief,/OPS-\d/);
    choices++;
  }
  for(const j of [4,5]) for(const {id} of items){
    const bad=structuredClone(rows);
    const set=new Set(bad[j].matchedIssues);
    if(!set.delete(id))set.add(id);
    bad[j].matchedIssues=[...set];
    const r=labelPreview(rule,'OPS',items,bad);
    assert.equal(r.consistent,false);
    assert.equal(r.confirmsEmpty,false);
    corruptions++;
  }
}
console.log({samples,choices,corruptions,noEmpty,full});

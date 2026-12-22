// Offline by default. --live reads only public Jira fields and does not change the snapshot.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { exclusionClauses } from '../src/policy.js';
import { labelPreview } from '../src/evidence.js';

const file = new URL('../examples/queue-impact.json', import.meta.url);
const projects = ['JRACLOUD', 'CONFCLOUD', 'JSDCLOUD'];
const label = 'accessibility';
const scope = project => 'project = '+project+' AND issuetype = Bug AND resolution IS EMPTY ORDER BY updated DESC, key DESC';
const mode = process.argv[2] || '--offline';
assert.ok(['--offline','--live','--capture'].includes(mode));

async function search(jql) {
  const query = new URLSearchParams({ jql, fields:'labels,updated', maxResults:'50' });
  const response = await fetch('https://jira.atlassian.com/rest/api/2/search?'+query,
    {signal:AbortSignal.timeout(20000), headers:{Accept:'application/json'}});
  if (!response.ok) throw Error('Public Jira search failed: '+response.status+' '+(await response.text()).slice(0,220));
  const {issues,total,startAt} = await response.json();
  assert.equal(startAt,0);
  assert.equal(issues.length, Math.min(total,50));
  assert.equal(new Set(issues.map(x=>x.key)).size,issues.length);
  return issues;
}

async function collect(project) {
  const jql = scope(project);
  const started = new Date().toISOString();
  const issues = await search(jql);
  assert.equal(issues.length,50);
  for (const {key,fields} of issues) {
    assert.match(key,new RegExp('^'+project+'-[0-9]+$'));
    assert.ok(Array.isArray(fields.labels) && fields.updated);
  }
  const keys = 'key IN ('+issues.map(i=>i.key).join(',')+')';
  const filter = exclusionClauses(label,project);
  const baseline = await search(keys+' AND '+filter.negative);
  const explicit = await search(keys+' AND '+filter.inclusive);
  const end = await search(keys);
  assert.equal(end.length,issues.length);
  const original = new Map(issues.map(x=>[x.key,x.fields.updated]));
  for (const row of [...baseline,...explicit,...end]) {
    assert.equal(row.fields.updated, original.get(row.key), 'Issue changed during measurement. Retry.');
  }
  // No account data, summaries, descriptions or unrelated label values are retained.
  const rows = issues.map(({key,fields})=>({
    key,
    group: !fields.labels.length ? 'empty' : fields.labels.some(v=>v.toLowerCase()===label) ? 'target' : 'other',
    baseline:baseline.some(x=>x.key===key), explicit:explicit.some(x=>x.key===key)
  }));
  return {project,started,ended:new Date().toISOString(),jql,rows};
}

function verify({project,jql,rows}) {
  assert.equal(jql,scope(project));
  assert.equal(rows.length,50);
  for (const row of rows) {
    assert.ok(['empty','target','other'].includes(row.group));
    assert.equal(row.baseline,row.group==='other');
    assert.equal(row.explicit,row.group!=='target');
  }
  // Replay the two observed query memberships through the same classifier as the Jira UI.
  // Positions stand in for Jira's internal numeric IDs.
  const issues=rows.map(({key},i)=>({key,id:i+1}));
  const matches=[()=>true,r=>r.group==='empty',r=>r.group==='target',r=>r.group!=='empty',
    r=>r.baseline,r=>r.explicit].map(predicate=>({
      matchedIssues:issues.filter((_,i)=>predicate(rows[i])).map(x=>x.id)
    }));
  const result=labelPreview(exclusionClauses(label,project),project,issues,matches);
  assert.ok(result.consistent);
  assert.equal(result.removed.length,0);
  return {project, sample:result.total, excluded:result.groups[1].total,
    eligible:result.total-result.groups[1].total, baseline:result.original, explicit:result.inclusive,
    newlyVisible:result.added.length};
}

const snapshot = mode==='--offline' ? JSON.parse(await readFile(file,'utf8')) : {label,samples:[]};
if (mode!=='--offline') for (const project of projects) snapshot.samples.push(await collect(project));
assert.equal(snapshot.label,label);
assert.deepEqual(snapshot.samples.map(s=>s.project),projects);
const counts = snapshot.samples.map(verify);
const sum = {project:'Total'};
for (const key of Object.keys(counts[0]).slice(1)) sum[key]=counts.reduce((n,row)=>n+row[key],0);
console.table([...counts,sum]);
console.log('Capture window (UTC)',snapshot.samples[0].started,snapshot.samples.at(-1).ended);
if (mode==='--capture') await writeFile(file,JSON.stringify(snapshot,null,2)+'\n',{flag:'wx'});

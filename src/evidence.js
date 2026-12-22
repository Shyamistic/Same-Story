import { checkRun } from './test-results.js';

// Compare published examples only. Generated field IDs can differ across issues.
// Keep case-sensitive values and units. Do not infer thresholds from examples.
const norm = text => text.trim().replace(/\s+/g,' ').toLowerCase();
export function policyRows(fixture, filter, kind='Approved') {
  const fields = fixture.fields.map(f=>[norm(f.label),f.unit || '',f.id]).sort(([a],[b])=>a.localeCompare(b));
  const outcomes = fixture.outcomes.map(o=>norm(o.label)).sort();
  if (new Set(fields.map(f=>f[0])).size!==fields.length || new Set(outcomes).size!==outcomes.length) return [];
  const scope = filter ? ['label',norm(filter.scope),filter.label] : ['general'];
  return fixture.cases.map(c => {
    const inputs=fields.map(([label,unit,id])=>[label,unit,c.input[id]]);
    return {
      signature: JSON.stringify([scope,outcomes,inputs]),
      input:inputs.map(([name,unit,value])=>name+' = '+value+(unit?' '+unit:'')).join(', '),
      outcome:fixture.outcomes.find(o=>o.id===c.expected).label,
      question:fixture.question,issueKey:fixture.issueKey,kind,revision:fixture.revision.slice(0,12)
    };
  });
}

export function comparePolicies(rows, focus) {
  const index=new Map(), conflicts=[], keys=new Set();
  let shared=0, total=0;
  for (const row of rows) {
    if (!index.has(row.signature)) index.set(row.signature,[]);
    const group=index.get(row.signature);
    for (const other of group) {
      if (other.issueKey===row.issueKey || (focus && row.issueKey!==focus && other.issueKey!==focus)) continue;
      shared++;
      if (norm(other.outcome)===norm(row.outcome)) continue;
      keys.add(row.issueKey);
      keys.add(other.issueKey);
      total++;
      const describe=({issueKey,kind,revision,question,outcome})=>({issueKey,kind,revision,question,outcome});
      if (conflicts.length<30) conflicts.push({input:row.input,left:describe(other),right:describe(row)});
    }
    group.push(row);
  }
  return {shared,total,conflicts,keys:[...keys]};
}

export function secondReview(round, fixture, actor, answers) {
  if (!actor || actor===round.owner) throw Error('A different signed-in Jira account must verify this decision.');
  if (!fixture || fixture.roundId!==round.id || fixture.revision!==round.revision) throw Error('Refresh this approval before verifying it.');
  if (!Array.isArray(answers) || answers.length!==fixture.cases.length) throw Error('Review every approved example.');
  const differences=[];
  for (const c of fixture.cases) {
    const matches=answers.filter(a=>a?.caseId===c.id);
    if (matches.length!==1 || !fixture.outcomes.some(o=>o.id===matches[0].outcome)) throw Error('Choose a valid outcome for every example.');
    if (c.expected!==matches[0].outcome) differences.push({caseId:c.id,outcome:matches[0].outcome});
  }
  return {actor,reviewedAt:new Date().toISOString(),roundId:round.id,revision:round.revision,differences};
}

export function reviewSummary(review, currentName) {
  if (!review) return {status:'Awaiting second reviewer'};
  return {status:review.differences.length?'Reviewer disagrees':'Verified by a second account',
    name:currentName || 'Jira reviewer',reviewedAt:review.reviewedAt,differences:review.differences};
}

export function labelQueries(filter, ids) {
  return ['id IN ('+ids.join(',')+')','labels IS EMPTY','labels IN ("'+filter.label+'")',
    'labels IS NOT EMPTY',filter.negative,filter.inclusive];
}

function classifyLabels(filter, ids, matches) {
  const requested = new Set(ids);
  if (!ids.length || ids.length>50 || requested.size!==ids.length || !ids.every(id=>Number.isSafeInteger(id) && id>0) ||
      !Array.isArray(matches) || matches.length!==6 || matches.some(m=>!Array.isArray(m?.matchedIssues) || m.errors?.length ||
        m.matchedIssues.some(id=>!requested.has(Number(id)))))
    throw Error('Jira did not confirm all label queries.');
  const [visible,empty,target,populated,bare,grouped]=matches.map(m=>new Set(m.matchedIssues.map(Number)));
  const labels=ids.map(id=>{
    if (!visible.has(id) || empty.has(id)===populated.has(id) || (empty.has(id)&&target.has(id)))
      throw Error('Jira could not verify every issue. Check permissions and indexing, then retry.');
    return empty.has(id)?'No labels':target.has(id)?'Contains '+filter.label:'Other labels only';
  });
  return {labels,bare,grouped};
}

// Keep this viewer-specific sample separate from the owner's saved test report.
export function labelPreview(filter, project, issues, matches) {
  const ids=issues.map(i=>Number(i.id));
  if (new Set(issues.map(i=>i.key)).size!==ids.length ||
      issues.some(i=>!/^\w+-\d+$/.test(i.key) || i.key.split('-')[0]!==project))
    throw Error('The project changed during the preview. Refresh and retry.');
  const {labels,bare,grouped}=classifyLabels(filter,ids,matches);
  const examples=new Map(), added=[], removed=[], emptyKeys=[];
  const groups=['No labels','Contains '+filter.label,'Other labels only'].map(label=>({
    label,total:0,original:0,inclusive:0
  }));
  issues.forEach(({key},i)=>{
    const group=groups.find(g=>g.label===labels[i]);
    group.total++;
    if (bare.has(ids[i])) group.original++;
    if (grouped.has(ids[i])) group.inclusive++;
    if (!examples.has(labels[i])) examples.set(labels[i],key);
    if (labels[i]==='No labels') emptyKeys.push(key);
    if (bare.has(ids[i])!==grouped.has(ids[i])) (grouped.has(ids[i])?added:removed).push(key);
  });
  const consistent=groups.every((g,i)=>g.original===(i===2?g.total:0) && g.inclusive===(i===1?0:g.total));
  const confirmsEmpty=consistent && !!emptyKeys.length && !removed.length && added.length===emptyKeys.length &&
    emptyKeys.every(k=>added.includes(k));
  return {project,total:ids.length,original:bare.size,inclusive:grouped.size,added,removed,confirmsEmpty,groups,consistent,
    controls:[...examples].map(([label,key])=>({label,key})),checkedAt:new Date().toISOString()};
}

export function liveLabelReport(fixture, filter, ids, matches) {
  const {labels,bare,grouped}=classifyLabels(filter,ids,matches);
  const controls=new Map(labels.map((label,index)=>[label,ids[index]]));
  if (ids.length!==3 || controls.size!==3 || fixture.cases.length!==3 || fixture.cases.some(c=>!controls.has(c.input.labels)))
    throw Error('Use one unlabeled issue, one with '+filter.label+' and one with unrelated labels only.');
  const run=(set,implementation)=>checkRun(fixture,{
    schemaVersion:1,issueKey:fixture.issueKey,roundId:fixture.roundId,revision:fixture.revision,implementation,
    cases:fixture.cases.map(c=>({id:c.id,actual:set.has(controls.get(c.input.labels))?'show':'hide'}))
  });
  return {...run(grouped,filter.inclusive),baseline:run(bare,filter.negative),
    source:'jira-jql',executedAt:new Date().toISOString(),roundId:fixture.roundId,revision:fixture.revision};
}

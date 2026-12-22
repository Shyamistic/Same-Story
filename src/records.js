import { kvs, WhereConditions } from '@forge/kvs';
import { visibleIssues } from './jira.js';
import { reviewStatus } from './review.js';
import { policyRows, reviewSummary } from './evidence.js';

function page(prefix, limit, cursor) {
  const q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(limit);
  return (cursor ? q.cursor(cursor) : q).getMany();
}

export function indexApproval(issueId, fixture) {
  // Reverse chronological order for lexicographic KVS queries.
  const stamp = 9999999999999 - Date.parse(fixture.approvedAt);
  return kvs.set('history:' + issueId + ':' + stamp + ':' + fixture.roundId, fixture);
}

// Index legacy records in bounded batches, without trusting a mutable issue key.
async function migratePage() {
  const status = await kvs.get('history-index-v1');
  if (status?.done) return true;
  const { results, nextCursor } = await page('approved:', 15, status?.cursor);
  await Promise.all(results.map(async ({ value }) => {
    const job = await kvs.get('job:' + value.roundId);
    if (job?.round?.issueId && job.round.id === value.roundId) await indexApproval(job.round.issueId, value);
  }));
  await kvs.set('history-index-v1',nextCursor ? {cursor:nextCursor} : {done:true});
  return !nextCursor;
}

export async function historyFor(issue) {
  const complete = await migratePage();
  const {results, nextCursor} = await page('history:' + issue.id + ':',20);
  const entries = new Map(results.map(r => [r.value.roundId,r.value]));
  // KVS queries are eventually consistent. Always include the latest approval.
  const id = await kvs.get('current:' + issue.id);
  const latest = id && await kvs.get('approved:' + id);
  if (latest) entries.set(id, latest);
  return { complete, truncated:Boolean(nextCursor), revision:issue.revision,
    entries:[...entries.values()].sort((a,b)=>b.approvedAt.localeCompare(a.approvedAt)).slice(0,20) };
}

export async function projectDecisions(projectId, cursor) {
  if (!/^\d+$/.test(projectId)) throw Error('Open Same Story decisions from a Jira project.');
  const {results,nextCursor} = await page('current:',25,cursor);
  const byId = new Map(results.map(r=>[r.key.slice('current:'.length),r.value]));
  const issues = await visibleIssues(projectId,[...byId.keys()]);
  const rows = [];
  for (let i=0; i<issues.length; i+=5) {
    const chunk = await Promise.all(issues.slice(i,i+5).map(async issue=>{
      const id = byId.get(issue.id);
      const job = await kvs.get('job:'+id);
      if (!job) return null;
      const records = job.state === 'ready' && job.revision === issue.revision ?
        await Promise.all(['approved','human','test-run','published','proposal','peer'].map(k=>kvs.get(k+':'+id))) : [];
      const [approved,,report,,proposal,peer]=records;
      const fixture=approved || proposal;
      const row={key:issue.key,title:issue.summary,...reviewStatus(issue.revision,job,...records)};
      if (fixture && fixture.issueKey===issue.key && fixture.revision===issue.revision && fixture.roundId===id) {
        row.policy=policyRows(fixture,job.round.labelFilter,approved?'Approved':'Proposed');
        if (!approved) row.stage='Proposed';
        else {
          row.peer=reviewSummary(peer).status;
          if (peer?.differences.length) row.needsReview=true;
          row.awaitingPeer=!peer;
          row.peerDisagrees=Boolean(peer?.differences.length);
          if (row.policy.length) {
            row.lookup={
              roundId:id,
              fields:fixture.fields.map(f=>{
                const spec=job.round.spec?.fields.find(field=>field.id===f.id);
                const values=spec?.values || [...new Set(fixture.cases.map(c=>c.input[f.id]))];
                return typeof values[0]==='number'?{...f,type:'integer'}:{...f,type:'enum',values};
              }),
              examples:fixture.cases.map(c=>({input:c.input,disputed:Boolean(peer?.differences.some(d=>d.caseId===c.id))}))
            };
          }
        }
      }
      return row;
    }));
    rows.push(...chunk.filter(Boolean));
  }
  return { rows, next:nextCursor ?? null };
}

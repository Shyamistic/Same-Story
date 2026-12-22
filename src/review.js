// Use whole minor units for money. A rate must come from the user or an
// explicitly selected data set, never the synthetic boundary-case distribution.
export function exposure({ volume, rate, cost }) {
  const number = (value, decimals) => {
    const s = String(value).trim();
    if (!(decimals ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(s)) throw Error('Check the volume, percentage and cost.');
    const [whole, fraction = ''] = s.split('.');
    return decimals ? Number(whole) * 100 + Number(fraction.padEnd(2,'0')) : Number(whole);
  };
  const count = number(volume, false), bp = number(rate, true), cents = number(cost, true);
  if (count < 1 || count > 100000000 || bp > 10000 || cents > 100000000 ||
    !Number.isSafeInteger(count * cents)) throw Error('Use a positive monthly volume, 0–100% and a smaller unit cost.');
  const total = (BigInt(count) * BigInt(bp) * BigInt(cents) + 5000n) / 10000n;
  return { affected: count * bp / 10000, monthly: Number(total) / 100 };
}

export const scenarioLifetime = 900;
export function makeScenario({volume, rate, cost, currency}, owner, fixture, now=Date.now()) {
  if (!['USD','INR','EUR','GBP','AUD','CAD'].includes(currency)) throw Error('Select a supported currency.');
  if (![volume,rate,cost].every(v=>['string','number'].includes(typeof v) && String(v).length<=20))
    throw Error('Enter the monthly volume, affected percentage and cost.');
  const totals=exposure({volume,rate,cost});
  return {owner,roundId:fixture.roundId,revision:fixture.revision,expires:now+scenarioLifetime*1000,
    result:{status:'scenario_estimate',issueKey:fixture.issueKey,currency,
      assumptions:{monthlyVolume:Number(volume),affectedPercent:Number(rate),unitCost:Number(cost)},...totals}};
}

export function readScenario(saved, owner, fixture, now=Date.now()) {
  if (!owner || !fixture || !saved || saved.owner!==owner || saved.roundId!==fixture.roundId ||
      saved.revision!==fixture.revision || !(saved.expires>now)) {
    return {status:'scenario_unavailable', instruction:'Request a new reference from Estimate business impact in Jira. Do not calculate an amount.'};
  }
  return saved.result;
}

function describe(fixture, c) {
  const input = fixture.fields.map(f => f.label + ' = ' + c.input[f.id] + (f.unit ? ' ' + f.unit : '')).join(', ');
  const outcome = fixture.outcomes.find(o => o.id === c.expected)?.label ?? c.expected;
  const key = JSON.stringify(fixture.fields.map(f =>
    [f.id, f.label, f.unit ?? '', c.input[f.id]]).sort(([a],[b]) => a.localeCompare(b)));
  return { key, input, outcome };
}

export function criteria(fixture) {
  return [
    'Same Story? · Approved acceptance criteria · ' + fixture.issueKey,
    fixture.question,
    ...fixture.cases.map((c,i) => {
      const row = describe(fixture,c);
      return (i+1) + '. Given ' + row.input + ', expect ' + row.outcome + '.';
    }),
    'Decision · ' + fixture.note,
    'Approved ' + fixture.approvedAt.slice(0,10) + ' · Revision ' + fixture.revision.slice(0,12)
  ];
}

export function compareDecisions(previous, current) {
  const rows = fixture => new Map((fixture?.cases ?? []).map(c => {
    const row = describe(fixture,c);
    return [row.key,row];
  }));
  const old = rows(previous), next = rows(current), changes = [];
  for (const [key,row] of next) {
    const prior = old.get(key);
    changes.push({ input:row.input, before:prior?.outcome, after:row.outcome,
      status: !prior ? 'Added' : prior.outcome === row.outcome ? 'Unchanged' : 'Changed' });
  }
  for (const [key,row] of old) if (!next.has(key)) {
    changes.push({ input:row.input, before:row.outcome, status:'Removed' });
  }
  return changes;
}

export function commentDocument(lines) {
  return { version:1, type:'doc', content:lines.map((line,i) => ({
    type:'paragraph', content:[{type:'text', text:line, ...(i===0 ? {marks:[{type:'strong'}]} : {})}]
  })) };
}

export function reviewStatus(revision, job, fixture, human, report, published) {
  if (job.revision !== revision) return {stage:'Story edited', needsReview:true};
  if (job.state === 'unsupported') return {stage:'No rule'};
  if (job.state === 'pending' && Date.now()-job.startedAt <= 180000) return {stage:'Preparing'};
  if (job.state !== 'ready') return {stage:'Retry needed',needsReview:true};
  if (!fixture) {
    if (!human) return {stage:'Awaiting answers',needsReview:true};
    const readers = [job.prediction, human.external].filter(r=>r?.answers);
    const split = human.answers.some(a=>a.outcome==='unsure' || readers.some(r=>
      r.answers.find(v=>v.caseId===a.caseId)?.outcome !== a.outcome));
    return {stage:split?'Unresolved':'Awaiting approval',needsReview:true,disagreement:split};
  }
  const live = report?.source==='jira-jql';
  const failed = Boolean(report && (report.passed !== report.total || (live && report.baseline.passed!==report.total)));
  return {stage:'Approved',approved:true, count:fixture.cases.length, approvedAt:fixture.approvedAt,
    posted:Boolean(published?.id), untested:!report, failed, needsReview:failed,
    test:live ? 'Live JQL · Original '+report.baseline.passed+'/'+report.total+' · Empty check '+report.passed+'/'+report.total :
      report ? 'Imported · '+report.passed + '/' + report.total + ' passed' : 'No report'};
}

export async function publishOnce(store, fixture, send) {
  const key = 'published:' + fixture.roundId;
  const existing = await store.get(key);
  if (existing?.id) return existing;
  if (existing) throw Error('Posting is pending. Check Jira comments before attempting another post.');
  // Claim before the network call. A lost response must never cause an automatic re-post.
  await store.set(key, { pending:true }, { keyPolicy:'FAIL_IF_EXISTS' });
  const response = await send(commentDocument(criteria(fixture)));
  if (!response.ok) {
    if ([400,401,403,404,413,429].includes(response.status)) await store.delete(key);
    throw Error('Jira did not confirm the comment. Check comments and your Add Comments permission.');
  }
  const {id} = await response.json();
  if (!id) throw Error('Check Jira for the posted comment.');
  const result = {id:String(id), postedAt:new Date().toISOString()};
  await store.set(key,result);
  return result;
}

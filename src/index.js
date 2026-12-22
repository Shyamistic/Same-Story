import { randomUUID } from 'node:crypto';
import { makeResolver } from '@forge/resolver';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { jiraAccountId, readIssue, probeLabels, previewRecentLabels, previewProjectLabels } from './jira.js';
import { labelFilter, buildLabelCheck, expandCategoryRules, exclusionClauses } from './policy.js';
import { draftReadings, predictIndependently } from './inference.js';
import { blindCases, buildRound, canApprove, makeFixture, shouldReuseRound, validateAnswers } from './round.js';
import { checkRun } from './test-results.js';
import { decisionLookup } from './decision.js';
import { postCriteria, siteAdmin, verifyReviewer, reviewerName, runLabelReport } from './jira.js';
import { comparePolicies, policyRows, secondReview, reviewSummary } from './evidence.js';
import { publishOnce, compareDecisions, makeScenario, readScenario, scenarioLifetime } from './review.js';
import { historyFor, indexApproval, projectDecisions } from './records.js';
import { getBudget, setLimit, metered } from './budget.js';
import { startPractice, practiceView, advancePractice, sampleImpact, compareImplementations } from './practice.js';

const jobs = new Queue({ key: 'generate-round' });
const jobKey = id => 'job:' + id;
const currentKey = id => 'current:' + id;
const getRecord = (round, field) => kvs.get(field + ':' + round.id);
const saveOnce = (round, field, value) =>
  kvs.set(field + ':' + round.id, value, { keyPolicy: 'FAIL_IF_EXISTS' });

async function launch(issue, owner, retry) {
  if (!issue.story || issue.story.length > 10000) throw new Error('Use a Jira story between 1 and 10,000 characters.');
  const current = await loadCurrent(issue);
  const filter = labelFilter(issue);
  if (!(current?.state === 'unsupported' && filter) && shouldReuseRound(current, issue.revision, retry)) return;
  const lock = 'launch:' + issue.id + ':' + issue.revision;
  try {
    await kvs.set(lock, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { unit: 'SECONDS', value: 180 } });
  } catch (error) {
    if (await kvs.get(lock)) throw new Error('Another request is preparing this revision. Refresh shortly.');
    throw error;
  }
  const id = randomUUID();
  try {
    if (filter) {
      await kvs.set(jobKey(id), buildLabelCheck(issue, owner, id, filter));
      await kvs.set(currentKey(issue.id), id);
      await kvs.delete(lock);
      return;
    }
    await kvs.set(jobKey(id), {
      state: 'pending', startedAt: Date.now(), revision: issue.revision, issue, owner
    }, { ttl: { unit: 'SECONDS', value: 3600 } });
    await kvs.set(currentKey(issue.id), id);
    await jobs.push({ body: { id } });
  } catch (error) {
    await kvs.set(jobKey(id), { state: 'error', revision: issue.revision, message: 'Could not queue this round.' });
    await kvs.delete(lock);
    throw error;
  }
}

export async function generateRound(event) {
  const { id } = event.body;
  const job = await kvs.get(jobKey(id));
  if (job?.state !== 'pending') return;
  const { issue, owner, revision } = job;
  const lock = 'launch:' + issue.id + ':' + revision;
  try {
    const draft = await metered(kvs, () => draftReadings(issue.story));
    let round;
    try {
      round = buildRound({ id, issue, owner, draft });
    } catch (error) {
      const feedback = error instanceof Error ? error.message.slice(0, 300) : 'Invalid decision table.';
      const corrected = await metered(kvs, () => draftReadings(issue.story, feedback));
      round = buildRound({ id, issue, owner, draft: corrected });
    }
    if (round.unsupported) {
      await kvs.set(jobKey(id), { state: 'unsupported', revision, reason: round.unsupported });
      return;
    }
    const expanded = expandCategoryRules(round.spec);
    if (expanded !== round.spec) round = buildRound({ id, issue, owner, draft: expanded });
    let prediction;
    try {
      prediction = await metered(kvs, () => predictIndependently(issue.story, round));
    } catch (error) {
      prediction = { error: error?.message?.startsWith('Daily Forge') ? error.message :
        'The Forge model could not record a prediction. Retry just the reader or use the MCP reader.' };
    }
    await kvs.set(jobKey(id), { state: 'ready', revision, round, prediction });
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    const message = /billing|payment|credits|subscription/i.test(detail) ?
      'Forge LLM billing is unavailable. Ask the app developer to verify billing in the Forge console.' :
      detail.startsWith('Forge LLM') || detail.startsWith('Daily Forge') ? detail :
        'Could not generate a valid decision table. Retry, or try a story with a clearly stated rule.';
    // Log the error class only. Model or provider errors can include issue content.
    console.warn('Round generation failed', { name: error?.name });
    await kvs.set(jobKey(id), { state: 'error', revision, message });
  } finally {
    if (Date.now() - job.startedAt < 175_000) await kvs.delete(lock);
  }
}

async function loadCurrent(issue) {
  const id = await kvs.get(currentKey(issue.id));
  return id ? kvs.get(jobKey(id)) : null;
}

async function requireRound(issue, actor, expectedId) {
  const current = await loadCurrent(issue);
  if (current?.state !== 'ready' || current.revision !== issue.revision ||
    (expectedId && expectedId !== current.round.id)) {
    throw new Error('That round is unavailable or belongs to an earlier revision. Refresh Same Story?');
  }
  if (current.round.owner !== actor) throw new Error('Only the person who started this round can answer or approve it.');
  return current;
}

async function present(issue, actor) {
  const current = await loadCurrent(issue);
  const filter = labelFilter(issue);
  if (filter && (!current || current.revision !== issue.revision || ['unsupported','error'].includes(current.state))) {
    return { state: 'label-check', issue, label: filter.label, scope: filter.scope };
  }
  if (!current) return { state: 'idle', issue };
  if (current.revision !== issue.revision) return { state: 'stale', issue };
  if (current.state === 'pending') {
    return Date.now() - current.startedAt > 180_000 ? { state: 'error', issue, message: 'Generation timed out.' } :
      { state: 'pending', issue };
  }
  if (current.state !== 'ready') return { ...current, issue };
  const { round, prediction } = current;
  const isOwner = actor === round.owner;
  const [human, external, fixture, report, published, proposal, peer, controls] =
    await Promise.all(['human', 'external', 'approved', 'test-run', 'published','proposal','peer','control-keys'].map(f => getRecord(round, f)));
  const revealedExternal = human?.external;
  return {
    state: 'ready', issue, packet: blindCases(round), stats: round.stats, isOwner, fixture: fixture ?? null,
    answered: Boolean(human), readerAvailable: Boolean(prediction.answers || external),
    own: isOwner ? human?.answers ?? null : null, report: report ?? null,
    readers: isOwner && human ? [prediction.answers ? { label: 'Forge model', ...prediction } : null,
      revealedExternal ? { label: 'MCP client', ...revealedExternal } : null].filter(Boolean) : [],
    readings: isOwner && human ? round.readings : [],
    spec: fixture ? expandCategoryRules(round.spec) ?? null : isOwner && human ? round.spec ?? null : null,
    filter: round.labelFilter && (human && isOwner || fixture) ? round.labelFilter : null,
    published: published ?? null, hasExternal: Boolean(external),
    proposal: !fixture && proposal ? proposal : null,
    peer:fixture ? reviewSummary(peer, peer ? await reviewerName(peer.actor) : undefined) : null,
    controls:isOwner ? controls ?? [] : [],
    readerError: prediction.error ?? null
  };
}

function requireActor(actor) {
  if (typeof actor !== 'string' || !actor) throw new Error('A signed-in Jira user is required.');
  return actor;
}

const definitions = {};
function define(name, handler) {
  definitions[name] = async ({ context, payload }) => {
    const actor = requireActor(context.accountId);
    const issue = await readIssue(String(context.extension?.issue?.id ?? ''));
    if (['answer', 'approve', 'importRun', 'retryReader','propose','peer','liveReport','withdraw'].includes(name) &&
      (typeof payload?.roundId !== 'string' || !payload.roundId)) throw new Error('Refresh the current round.');
    await handler(issue, actor, payload ?? {});
    return present(issue, actor);
  };
}
define('load', async () => {});
definitions.budget = async ({context}) => {
  requireActor(context.accountId);
  return getBudget(kvs);
};
async function currentApproval(issue) {
  const current = await loadCurrent(issue);
  if (current?.state !== 'ready' || current.revision !== issue.revision) return null;
  const fixture = await getRecord(current.round,'approved');
  return fixture?.revision===issue.revision && fixture.issueKey===issue.key ? fixture : null;
}
definitions.shareScenario = async ({context,payload}) => {
  const owner = requireActor(context.accountId);
  const issue = await readIssue(String(context.extension?.issue?.id ?? ''));
  const fixture = await currentApproval(issue);
  if (!fixture || fixture.roundId!==payload?.roundId) throw Error('Refresh the decision before sharing an estimate.');
  const reference = randomUUID().slice(-12).toUpperCase();
  await kvs.set('scenario:'+issue.id+':'+reference, makeScenario(payload.values, owner, fixture),
    {keyPolicy:'FAIL_IF_EXISTS',ttl:{unit:'SECONDS',value:scenarioLifetime}});
  return {reference,issueKey:issue.key};
};
definitions.project = async ({context,payload}) => {
  requireActor(context.accountId);
  const project = context.extension?.project;
  const page = await projectDecisions(String(project?.id ?? ''),payload?.cursor);
  if (payload?.cursor) return page;
  const [budget,admin]=await Promise.all([getBudget(kvs),siteAdmin()]);
  return { ...page, budget, admin, project:project.key };
};
definitions.queueCheck = async ({context,payload})=>{
  requireActor(context.accountId);
  const project=context.extension?.project?.key;
  const filter=exclusionClauses(payload?.label,project);
  const result=await previewProjectLabels(project,filter);
  return {...result,negative:filter.negative,withEmpty:filter.inclusive,label:filter.label};
};
definitions.limit = async ({context,payload}) => {
  requireActor(context.accountId);
  if (!context.extension?.project?.id || !await siteAdmin()) throw Error('Only Jira administrators can change the cap.');
  await setLimit(kvs,payload.limit);
  return getBudget(kvs);
};
definitions.history = async ({context}) => {
  requireActor(context.accountId);
  const issue = await readIssue(String(context.extension?.issue?.id ?? ''));
  return historyFor(issue);
};
define('publish', async (issue, actor, {roundId, revision, confirmed}) => {
  if (!roundId || revision !== issue.revision || confirmed !== true) throw Error('Review this revision before posting.');
  const {round} = await requireRound(issue, actor, roundId);
  const fixture = await getRecord(round,'approved');
  if (!fixture || fixture.revision !== revision || fixture.issueKey !== issue.key) throw Error('No matching approval.');
  await publishOnce(kvs, fixture, body => postCriteria(issue,body));
});
for (const action of ['probeLabels','previewLabels']) definitions[action] = async ({ context, payload }) => {
  const actor = requireActor(context.accountId);
  const issue = await readIssue(String(context.extension?.issue?.id ?? ''));
  const current = await loadCurrent(issue);
  const round = current?.round;
  if (!round?.labelFilter || round.issueKey!==issue.key || round.id !== payload?.roundId || current.revision !== issue.revision ||
    !(await getRecord(round, 'approved') || (actor === round.owner && await getRecord(round, 'human')))) {
    throw new Error('Reveal a current label round before checking Jira.');
  }
  return action==='previewLabels' ? previewRecentLabels(issue) : probeLabels(issue, labelFilter(issue));
};
define('start', async (issue, actor, payload) => {
  if (payload.labelOnly && (payload.revision !== issue.revision || !labelFilter(issue))) {
    throw new Error('The story changed. Refresh before checking the filter.');
  }
  const current = await loadCurrent(issue);
  if (!labelFilter(issue)) {
    if (payload.confirmed !== true || payload.revision !== issue.revision) throw Error('Confirm generation for the current revision.');
    if ((await getBudget(kvs)).remaining < 2) throw Error('At least two model calls must remain for a new review.');
  }
  if (current?.round && current.revision === issue.revision && current.round.owner !== actor) {
    throw new Error('This revision already has a round.');
  }
  if (current?.round && await getRecord(current.round, 'approved') && current.revision === issue.revision) {
    throw new Error('This revision already has an approved fixture.');
  }
  await launch(issue, actor, payload.retry === true && current?.state === 'error');
});
define('retryReader', async (issue, actor, { roundId, confirmed }) => {
  if (confirmed !== true) throw Error('Confirm the billed prediction first.');
  const current = await requireRound(issue, actor, roundId);
  if (!current.prediction.error || await getRecord(current.round, 'human') ||
    await getRecord(current.round, 'external')) return;
  const lock = 'reader-retry:' + roundId;
  await kvs.set(lock, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { unit: 'SECONDS', value: 60 } });
  try {
    const prediction = await metered(kvs, () => predictIndependently(issue.story, current.round));
    if (!await getRecord(current.round, 'human')) await kvs.set(jobKey(roundId), { ...current, prediction });
  } finally {
    await kvs.delete(lock);
  }
});
define('answer', async (issue, actor, { roundId, answers }) => {
  const { round, prediction } = await requireRound(issue, actor, roundId);
  const external = await getRecord(round, 'external');
  if (!prediction.answers && !external) {
    throw new Error('Record a blind model or MCP prediction first.');
  }
  if (await getRecord(round, 'human')) return;
  await saveOnce(round, 'human', { answers: validateAnswers(round, answers, { abstain: true }), external: external ?? null });
});
define('propose', async (issue,actor,{roundId,answers,note,additional,confirmed})=>{
  const {round}=await requireRound(issue,actor,roundId);
  if (confirmed!==true || !await getRecord(round,'human') || await getRecord(round,'approved'))
    throw Error('Only revealed, unapproved cases can be shared as a proposal.');
  const {approvedAt,...proposal}=makeFixture(round,answers,note,undefined,additional);
  await kvs.set('proposal:'+roundId,{...proposal,proposedAt:approvedAt});
});
define('withdraw',async(issue,actor,{roundId})=>{
  await requireRound(issue,actor,roundId);
  await kvs.delete('proposal:'+roundId);
});
define('peer',async(issue,actor,{roundId,answers})=>{
  const current=await loadCurrent(issue);
  const fixture=await currentApproval(issue);
  if (!fixture || fixture.roundId!==roundId || current?.round?.id!==roundId) throw Error('Refresh this approval.');
  const record=secondReview(current.round,fixture,actor,answers);
  await verifyReviewer(actor);
  await saveOnce(current.round,'peer',record);
});
define('liveReport',async(issue,actor,{roundId,keys})=>{
  const {round}=await requireRound(issue,actor,roundId);
  const fixture=await currentApproval(issue);
  if (!fixture || fixture.roundId!==roundId || !round.labelFilter) throw Error('Open a current approved label rule.');
  const report=await runLabelReport(issue,fixture,keys);
  const latest=await currentApproval(await readIssue(issue.id));
  if (latest?.roundId!==roundId) throw Error('The approval changed while testing. Refresh Jira.');
  await kvs.set('control-keys:'+round.id,keys);
  await kvs.set('test-run:'+round.id,report);
});
define('approve', async (issue, actor, { roundId, answers, note, additional, confirmed }) => {
  if (confirmed!==true) throw Error('Review the selected outcomes before approving.');
  const { round } = await requireRound(issue, actor, roundId);
  if (!canApprove(actor, round, (await getRecord(round, 'human'))?.answers)) throw new Error('Answer the cases before approving.');
  let fixture = await getRecord(round, 'approved');
  if (!fixture) {
    fixture = makeFixture(round, answers, note, undefined, additional);
    await saveOnce(round, 'approved', fixture);
  }
  await indexApproval(issue.id,fixture);
  await kvs.delete('proposal:'+round.id);
});
define('importRun', async (issue, actor, { roundId, report }) => {
  const { round } = await requireRound(issue, actor, roundId);
  const result = checkRun(await getRecord(round, 'approved'), report);
  await kvs.set('test-run:' + round.id, { ...result, importedAt: new Date().toISOString() });
});
// Practice uses a separate, private namespace. It never changes the issue's
// current round, and neither the MCP tools nor Rovo can retrieve it.
const practiceOptions = { keyPolicy: 'FAIL_IF_EXISTS', ttl: { unit: 'SECONDS', value: 86400 } };

async function practiceSession(issue, actor, id) {
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Start a new sample.');
  const key = 'practice:' + issue.id + ':' + id;
  const session = await kvs.get(key);
  if (!session || session.round.owner !== actor) throw new Error('This sample is unavailable. Start a new one.');
  const [own, fixture] = await Promise.all([kvs.get(key + ':own'), kvs.get(key + ':fixture')]);
  return { ...session, key, own, fixture };
}

definitions.practice = async ({ context, payload }) => {
  const actor = requireActor(context.accountId);
  const issue = await readIssue(String(context.extension?.issue?.id ?? ''));
  if (payload.action === 'start') {
    const id = randomUUID();
    const session = startPractice(id, actor, payload.threshold);
    await kvs.set('practice:' + issue.id + ':' + id, session, practiceOptions);
    return practiceView(session);
  }
  const session = await practiceSession(issue, actor, payload.roundId);
  if (payload.action === 'answer' && !session.own) {
    advancePractice(session, 'answer', payload);
    await kvs.set(session.key + ':own', session.own, practiceOptions);
  }
  if (payload.action === 'approve' && !session.fixture && session.own) {
    advancePractice(session, 'approve', payload);
    await kvs.set(session.key + ':fixture', session.fixture, practiceOptions);
  }
  return practiceView(session);
};

for (const name of ['sampleImpact', 'compareRules']) {
  definitions[name] = async ({ context, payload }) => {
    const actor = requireActor(context.accountId);
    const issue = await readIssue(String(context.extension?.issue?.id ?? ''));
    let spec, fixture, threshold;
    if (payload.practice) {
      const session = await practiceSession(issue, actor, payload.roundId);
      if (!session.own) throw new Error('Answer the cases first.');
      spec = session.round.spec;
      fixture = session.fixture;
      threshold = session.threshold;
    } else {
      const current = await loadCurrent(issue);
      if (current?.state !== 'ready' || current.revision !== issue.revision ||
        current.round.id !== payload.roundId) throw new Error('Refresh this issue before running a check.');
      const { round } = current;
      fixture = await getRecord(round, 'approved');
      if (!fixture && (round.owner !== actor || !await getRecord(round, 'human'))) throw new Error('Approval is pending.');
      spec = fixture ? expandCategoryRules(round.spec) : round.spec;
    }
    if (!spec) throw new Error('This earlier decision has no saved rules.');
    return name === 'sampleImpact' ? sampleImpact(spec, threshold) : compareImplementations(spec, fixture, threshold);
  };
}
export const handler = makeResolver(definitions);

export async function getBlindCases({ issueKey }) {
  const [actor, issue] = await Promise.all([jiraAccountId(), readIssue(issueKey)]);
  const { round } = await requireRound(issue, actor);
  if (await getRecord(round, 'human')) throw new Error('This round has already been revealed.');
  return { ...blindCases(round), story: issue.story };
}

export async function submitPredictions({ issueKey, roundId, answersJson, model }) {
  const [actor, issue] = await Promise.all([jiraAccountId(), readIssue(issueKey)]);
  if (typeof roundId !== 'string' || !roundId) throw new Error('Use the round ID from get-blind-cases.');
  const { round } = await requireRound(issue, actor, roundId);
  if (await getRecord(round, 'human')) throw new Error('This round has already been revealed.');
  if (await getRecord(round, 'external')) throw new Error('This round already has an external prediction.');
  if (typeof answersJson !== 'string' || answersJson.length > 9000) throw new Error('Expected a JSON answer array.');
  const answers = validateAnswers(round, JSON.parse(answersJson), { abstain: true });
  await saveOnce(round, 'external', {
    model: typeof model === 'string' && model.trim() ? model.trim().slice(0, 100) : 'Model not reported',
    answers, recordedAt: new Date().toISOString()
  });
  const revealed = await getRecord(round, 'human');
  return { recorded: !revealed || Boolean(revealed.external), roundId: round.id };
}

export async function getApprovedExamples({ issueKey }) {
  const issue = await readIssue(issueKey);
  const current = await loadCurrent(issue);
  if (current?.state !== 'ready' || current.revision !== issue.revision) return { approved: false };
  const fixture = await getRecord(current.round, 'approved');
  return fixture ? { approved: true, fixture } : { approved: false };
}

export async function lookupDecision({ issueKey, inputJson }) {
  const issue = await readIssue(issueKey);
  const current = await loadCurrent(issue);
  if (current?.state !== 'ready' || current.revision !== issue.revision) return decisionLookup(null);
  const fixture = await getRecord(current.round, 'approved');
  const result=decisionLookup(fixture, inputJson, fixture ? await getRecord(current.round, 'test-run') : null);
  if (fixture) result.secondReview=reviewSummary(await getRecord(current.round,'peer')).status;
  return result;
}

async function sharedPolicy(issue) {
  const job=await loadCurrent(issue);
  if (job?.state!=='ready' || job.revision!==issue.revision) return [];
  const approved=await getRecord(job.round,'approved');
  const fixture=approved || await getRecord(job.round,'proposal');
  if (!fixture || fixture.roundId!==job.round.id || fixture.issueKey!==issue.key || fixture.revision!==issue.revision) return [];
  return policyRows(fixture,job.round.labelFilter,approved?'Approved':'Proposed');
}
export async function policyConflict({issueKey,otherKey}) {
  const [a,b]=await Promise.all([readIssue(issueKey),readIssue(otherKey)]);
  if (a.id===b.id || a.key.split('-')[0]!==b.key.split('-')[0]) throw Error('Choose two different issues from one project.');
  const groups=await Promise.all([sharedPolicy(a),sharedPolicy(b)]);
  if (groups.some(g=>!g.length)) return {status:'missing_current_examples'};
  const {shared,total,conflicts}=comparePolicies(groups.flat());
  return {status:total?'potential_conflict':shared?'matched_examples_agree':'no_comparable_examples',shared,total,conflicts};
}

export async function decisionChanges({ issueKey }) {
  const issue = await readIssue(issueKey);
  const { entries, complete } = await historyFor(issue);
  const [latest, previous] = entries;
  if (!complete) return {status:'indexing_history', issueKey:issue.key};
  if (!latest) return {status:'no_approvals',issueKey:issue.key};
  const describe = f => ({approvedAt:f.approvedAt,question:f.question,note:f.note,revision:f.revision.slice(0,12)});
  const current = await loadCurrent(issue);
  return {
    status: previous ? 'compared' : 'only_one_approval', issueKey:issue.key,
    latestIsCurrent:latest.revision===issue.revision && current?.round?.id===latest.roundId,
    latest:describe(latest), previous:previous ? describe(previous) : null,
    changes:previous ? compareDecisions(previous,latest) : []
  };
}

export async function impactEstimate({issueKey,reference}) {
  if (typeof reference!=='string' || !/^[A-F0-9]{12}$/i.test(reference)) return readScenario(null);
  const [owner,issue]=await Promise.all([jiraAccountId(),readIssue(issueKey)]);
  const [saved,fixture]=await Promise.all([kvs.get('scenario:'+issue.id+':'+reference.toUpperCase()),currentApproval(issue)]);
  const result=readScenario(saved,owner,fixture);
  return result.status==='scenario_estimate' ? {...result,reference} : result;
}

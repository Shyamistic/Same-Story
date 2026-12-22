import { createHash } from 'node:crypto';
import { asUser, route } from '@forge/api';
import { labelQueries, liveLabelReport, labelPreview } from './evidence.js';
import { labelFilter } from './policy.js';

function plainText(node) {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
  if (node.type === 'hardBreak') return '\n';
  const inline = ['paragraph', 'heading', 'codeBlock'].includes(node.type);
  return (Array.isArray(node.content) ? node.content : []).map(plainText).join(inline ? '' : '\n');
}

export async function readIssue(issueId) {
  if (typeof issueId !== 'string' || !/^(?:\d{1,24}|[a-z][a-z0-9_]{0,39}-\d{1,24})$/i.test(issueId)) {
    throw new Error('Open a Jira issue or enter its issue key.');
  }
  const response = await asUser().requestJira(route`/rest/api/3/issue/${issueId}?fields=summary,description`);
  if (!response.ok) throw new Error('This issue is unavailable to the signed-in Jira user.');
  const issue = await response.json();
  return issueSnapshot(issue);
}

export function issueSnapshot(issue) {
  const raw = issue.fields?.description;
  const story = [issue.fields?.summary, typeof raw === 'string' ? raw : plainText(raw)].filter(Boolean).join('\n\n').trim();
  return { id: String(issue.id), key: issue.key, summary: issue.fields?.summary ?? '', story,
    revision: createHash('sha256').update(story).digest('hex') };
}

export function postCriteria(issue, body) {
  return asUser().requestJira(route`/rest/api/3/issue/${issue.id}/comment`, {
    method:'POST', headers:{ Accept:'application/json', 'Content-Type':'application/json' },
    body:JSON.stringify({ body })
  });
}

export async function siteAdmin() {
  const response = await asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  return response.ok && (await response.json()).permissions?.ADMINISTER?.havePermission === true;
}

export async function visibleIssues(projectId, ids) {
  if (!/^\d+$/.test(projectId) || !ids.length || !ids.every(id => /^\d+$/.test(id))) return [];
  const response = await asUser().requestJira(route`/rest/api/3/search/jql`, {
    method:'POST', headers:{Accept:'application/json','Content-Type':'application/json'},
    body: JSON.stringify({ jql:'project = ' + projectId + ' AND id IN (' + ids.join(',') + ')',
      fields:['summary','description'],maxResults:ids.length })
  });
  if (!response.ok) throw Error('Could not read project issues with your Jira permissions.');
  const data = await response.json();
  return data.issues.map(issueSnapshot);
}

export async function jiraAccountId() {
  const response = await asUser().requestJira(route`/rest/api/3/myself`);
  if (!response.ok) throw new Error('Authorize Same Story? to act as your Jira user.');
  const { accountId } = await response.json();
  if (typeof accountId !== 'string' || !accountId) throw new Error('A signed-in Jira user is required.');
  return accountId;
}

export async function verifyReviewer(actor) {
  const res=await asUser().requestJira(route`/rest/api/3/myself`);
  if (!res.ok) throw Error('Unable to verify your Jira identity.');
  const profile=await res.json();
  if (profile.accountId!==actor || profile.accountType!=='atlassian') throw Error('Use a signed-in Jira user account.');
}

// Read the name under the viewer's Jira permissions. No profile fields go into KVS.
export async function reviewerName(actor) {
  if (!actor) return;
  try {
    const res = await asUser().requestJira(route`/rest/api/3/user?accountId=${actor}`);
    if (!res.ok) return;
    const profile = await res.json();
    if (profile.accountId === actor && profile.active !== false && typeof profile.displayName === 'string') {
      return profile.displayName;
    }
  } catch {
    // Restricted profiles and temporary Jira errors must not hide the review.
    return;
  }
}

export async function runLabelReport(issue,fixture,keys) {
  const filter=labelFilter(issue);
  if (!filter || !Array.isArray(keys) || keys.length!==3 || keys.some(k=>typeof k!=='string' || !/^[a-z][a-z0-9_]*-\d+$/i.test(k)))
    throw Error('Supply three Jira issue keys for this label policy.');
  const controls=await Promise.all(keys.map(readIssue));
  if (controls.some(c=>c.key.split('-')[0]!==issue.key.split('-')[0])) throw Error('Use controls from this project.');
  const ids=controls.map(c=>Number(c.id));
  if (new Set(ids).size!==3 || !ids.every(Number.isSafeInteger)) throw Error('Use three different Jira issues.');
  return liveLabelReport(fixture,filter,ids,await matchLabels(filter,ids));
}

async function matchLabels(filter,ids,project) {
  const jqls=labelQueries(filter,ids);
  if (project) jqls[0]='project = "'+project+'" AND '+jqls[0];
  const response=await asUser().requestJira(route`/rest/api/3/jql/match`,{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify({issueIds:ids,jqls})
  });
  if (!response.ok) throw Error('Jira could not run the label clauses.');
  return (await response.json()).matches;
}

export async function previewRecentLabels(issue) {
  const project=issue.key.split('-')[0];
  const filter=labelFilter(issue);
  return previewProjectLabels(project,filter);
}

export async function previewProjectLabels(project,filter) {
  if (!filter || typeof project!=='string' || !/^[a-z][a-z0-9_]*$/i.test(project)) throw Error('Open a supported Jira label rule.');
  const response=await asUser().requestJira(route`/rest/api/3/search/jql`,{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify({jql:'project = "'+project+'" ORDER BY updated DESC, key DESC',fields:['updated'],maxResults:50})
  });
  if (!response.ok) throw Error('Could not read recent work items with your Jira permissions.');
  const {issues,nextPageToken,isLast}=await response.json();
  if (!Array.isArray(issues) || !issues.length) throw Error('No recent work items available for this preview.');
  const ids=issues.map(i=>Number(i.id));
  if (ids.length>50 || !ids.every(id=>Number.isSafeInteger(id)&&id>0)) throw Error('Invalid Jira search results.');
  const preview=labelPreview(filter,project,issues,await matchLabels(filter,ids,project));
  // Never send Jira's pagination token to the panel or fetch a second page.
  return {...preview,hasMore:Boolean(nextPageToken) || isLast===false};
}

// Read-only probe of the two label clauses against the open issue alone.
// Do not execute arbitrary user JQL or imply the named project was queried.
export async function probeLabels(issue, filter) {
  const id = Number(issue.id);
  if (!Number.isSafeInteger(id) || !filter) throw new Error('Open a supported label filter story.');
  const response = await asUser().requestJira(route`/rest/api/3/jql/match`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ issueIds: [id], jqls: ['labels IS EMPTY', filter.negative, filter.inclusive] })
  });
  if (!response.ok) throw new Error('Jira could not check these clauses. Try again later.');
  const { matches } = await response.json();
  if (matches?.length !== 3 || matches.some(m => m.errors?.length || !Array.isArray(m.matchedIssues))) {
    throw new Error('Jira did not return a valid match for each clause.');
  }
  return matches.map(m => m.matchedIssues.some(value => String(value) === issue.id));
}

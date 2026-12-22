import { comparePolicies, policyRows } from '../src/evidence.js';
import { compareDecisions } from '../src/review.js';
import { makeFixture } from '../src/round.js';
import { conflictCards } from './evidence.js';
import { esc } from './workbench.js';
import { sampleScope } from './queue.js';

export function previewBox(state) {
  if (!state.filter || state.practice) return '';
  const project=state.issue.key.split('-')[0];
  return `<section class="reach" id="recent-preview">
    <div class="eyebrow">Live Jira preview · ${esc(project)}</div>
    <h3>Which items would change?</h3>
    <p>Compare the two label clauses on up to 50 recently updated items you can see in ${esc(project)}. This skips all other filter conditions.</p>
    <button type="button" data-action="preview-labels">Preview recent items</button>
    <small>Read only · No saved results or AI calls</small>
    <div id="reach-result" role="status"></div>
  </section>`;
}

export function previewResult(result,state) {
  const {total,original,inclusive,added,removed,controls}=result;
  const bar=(title,value)=>`<div class="bar"><span>${title}</span><progress value="${value}" max="${total}" aria-label="${title}"></progress><strong>${value}</strong></div>`;
  const links=(title,keys)=>keys.length?`<details class="changes"><summary>${title} · ${keys.length}</summary>
    <div class="actions">${keys.map(key=>`<button class="secondary" data-open-issue="${esc(key)}">${esc(key)}</button>`).join('')}</div></details>`:'';
  const autofill=state.fixture && state.isOwner;
  const difference=added.length && !removed.length?'newly included with the empty-label check':
    removed.length && !added.length?'newly excluded with the empty-label check':'would change their result';
  return `${sampleScope(result)}
    ${result.consistent===false?'<p role="alert">Jira results conflict with the label checks. Review the items before using either clause.</p>':
      !added.length && !removed.length?'<p>No unlabeled item in this sample. A tie here cannot establish that the clauses are equivalent.</p>':''}
    <div class="reach-count"><strong>${added.length+removed.length} of ${total}</strong> ${difference}</div>
    ${bar('Original clause',original)}${bar('With empty-label check',inclusive)}
    ${links('Newly included',added)}${links('Newly excluded',removed)}
    <p><b>${controls.length} of 3 test conditions found</b></p>
    ${controls.map(c=>`<div class="control-row"><span>${esc(c.label)}</span><b>${esc(c.key)}</b></div>`).join('')}
    ${controls.length===3 ? (autofill?'<button class="secondary" data-action="fill-controls">Use these three in the test form</button><small>Review the keys before running the test.</small>':''):
      '<small>A complete test needs an empty label field, the excluded label and unrelated labels. Supply missing keys manually after approval.</small>'}`;
}

export async function readPolicies(call,target) {
  const policies=[], seen=new Set();
  let cursor;
  do {
    const page=await call('project',{cursor});
    if (!target.isConnected) return [];
    policies.push(...page.rows.flatMap(row=>row.policy || []));
    cursor=page.next;
    if (cursor && seen.has(cursor)) throw Error('The scan did not finish. Refresh and retry.');
    seen.add(cursor);
  } while(cursor);
  return policies;
}

// A private preview of the current form. Never use an earlier shared proposal
// as a substitute for the selections about to be approved.
export function approvalPreview(state,payload,policies) {
  const {packet,spec,filter,proposal}=state;
  const fixture=makeFixture({...packet,id:packet.roundId,spec},payload.answers,payload.note,undefined,payload.additional);
  const current=policyRows(fixture,filter,'Your selection');
  const others=policies.filter(p=>p.issueKey!==fixture.issueKey);
  const scan=comparePolicies([...others,...current],fixture.issueKey);
  const changes=compareDecisions(proposal,fixture);
  const changed=proposal && (changes.some(c=>c.status!=='Unchanged') || proposal.note!==fixture.note);
  return `<h3 tabindex="-1">Review before approval</h3>
    <p>Readers of ${esc(fixture.issueKey)} can see these outcomes and your note in Jira and Same Story Guide. Approval is final for this revision. The decision remains in history without automatic expiry.</p>
    ${changed?'<p class="fail"><b>This differs from your shared proposal.</b></p>':''}
    ${changes.map(c=>`<div class="evidence-row">${esc(c.input)}<br>
      ${c.status==='Changed'?esc(c.before)+' → ':''}<b>${esc(c.after ?? 'Removed from this decision')}</b></div>`).join('')}
    <p class="approval-note">${esc(fixture.note)}</p>
    ${conflictCards(scan,fixture.issueKey)}
    ${scan.total?'<label class="ack"><input type="checkbox" id="review-conflict">I reviewed the differences and want to keep these outcomes.</label>':''}
    <div class="actions"><button type="button" data-action="confirm-approval" ${scan.total?'disabled':''}>Confirm approval</button>
    <button type="button" class="secondary" data-action="cancel-approval">Edit choices</button></div>`;
}

import { matchApproved } from '../src/decision.js';
import { comparePolicies } from '../src/evidence.js';
import { esc } from './workbench.js';
import { conflictCards } from './evidence.js';

const displayChoice=value=>/^[a-z]+(?:_[a-z]+)+$/.test(value)
  ? value[0].toUpperCase()+value.slice(1).replaceAll('_',' · ') : value;

export function supportPanel(rows) {
  const decisions=rows.filter(r=>r.approved && r.lookup);
  if (!decisions.length) return '';
  return `<details class="tool support"><summary>Check a case against an approved policy</summary>
    <p>Get the approved answer for one exact input. Your entries stay in this tab.</p>
    <label>Policy<select id="support-policy"><option value="">Choose a decision</option>
      ${decisions.map(r=>`<option value="${esc(r.key)}">${esc(r.key+' · '+r.title)}</option>`).join('')}
    </select></label>
    <div id="support-form"></div><div id="answer" role="status"></div></details>`;
}

export function supportForm(row) {
  if (!row?.lookup) return '';
  return `<form id="check-case"><p><b>${esc(row.policy[0].question)}</b></p>
    <div class="grid">${row.lookup.fields.map((f,i)=>`<label>${esc(f.label)}${f.unit?' ('+esc(f.unit)+')':''}
      ${f.type==='integer'?`<input name="f${i}" type="number" min="-1000000000" max="1000000000" step="1" required>`:
        `<select name="f${i}" required><option value="">Select a value</option>${f.values.map(v=>`<option value="${esc(v)}">${esc(displayChoice(v))}</option>`).join('')}</select>`}
    </label>`).join('')}</div><button>Check current decision</button></form>`;
}

export function supportAnswer(rows,key,roundId,input) {
  const row=rows.find(r=>r.key===key && r.approved && r.lookup?.roundId===roundId);
  if (!row) return '<p class="fail">This decision changed or is no longer available. Refresh the dashboard.</p>';
  const examples=row.lookup.examples;
  const match=matchApproved({cases:examples},input);
  const open=`<button type="button" class="secondary" data-issue="${esc(key)}">Open ${esc(key)}</button>`;
  if (!match) return '<div class="answer caution"><b>No approved answer for this input</b><p>Ask the policy owner to review this case before advising anyone.</p>'+open+'</div>';
  const policy=row.policy[examples.indexOf(match)];
  const other=rows.flatMap(r=>r.key===key?[]:r.policy || []).filter(p=>p.signature===policy.signature);
  const scan=comparePolicies([policy,...other],key);
  const hold=match.disputed || scan.total>0;
  const description=row.lookup.fields.map(f=>f.label+' = '+displayChoice(input[f.id])+(f.unit?' '+f.unit:'')).join(', ');
  return `<div class="answer ${hold?'caution':''}"><div class="eyebrow">${hold?'Review before using this answer':'Exact approved example'}</div>
    <h2>${esc(policy.outcome)}</h2><p>${esc(description)}</p>
    <small>${esc(key)} · Approved ${esc(new Date(row.approvedAt).toLocaleDateString())} · Revision ${esc(policy.revision)}</small>
    <p>${esc(row.peer)}${match.disputed?' · The reviewer disagrees on this example.':''}</p>
    <p>${esc(row.test)} · ${row.untested?'Implementation behavior is unknown.':'Only the reported cases were checked.'}</p>
    ${scan.total?conflictCards(scan,key):'<small>Checked this input against visible project examples only.</small>'}${open}</div>`;
}

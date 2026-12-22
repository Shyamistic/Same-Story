import { criteria, compareDecisions, exposure } from '../src/review.js';
import { esc } from './workbench.js';

export function calculator() {
  return `<details class="tool calculator" id="impact-calculator"><summary>Estimate business impact</summary>
    <p>What could a different interpretation cost each month? Enter your own assumptions or use the disagreement rate from your CSV.</p>
    <form id="calculator">
    <div class="grid">
      <label>Monthly volume<input name="volume" type="number" min="1" max="100000000" placeholder="e.g. 5000" required></label>
      <label>Affected share (%)<input name="rate" type="number" min="0" max="100" step="0.01" placeholder="e.g. 4" required></label>
      <label>Cost per affected case<input name="cost" type="number" min="0" max="1000000" step="0.01" placeholder="e.g. 12.50" required></label>
      <label>Currency<select name="currency"><option>USD</option><option>INR</option><option>EUR</option><option>GBP</option><option>AUD</option><option>CAD</option></select></label>
    </div>
    <button type="submit">Calculate exposure</button>
    <div role="status" id="estimate"></div></form>
    <small>Scenario estimate only. Inputs stay in this panel unless you choose to explain them in Rovo. Generated cases never set your percentage.</small>
  </details>`;
}

export function calculate(form, allowGuide) {
  const values=Object.fromEntries(new FormData(form));
  const target=form.querySelector('#estimate');
  try {
    const {monthly,affected}=exposure(values);
    const format=new Intl.NumberFormat(undefined,{style:'currency',currency:values.currency});
    target.innerHTML='<div class="estimate"><div class="eyebrow">Estimated monthly exposure</div><strong>'+
      esc(format.format(monthly))+'</strong><p>'+esc(affected.toLocaleString())+' affected cases × '+
      esc(format.format(Number(values.cost)))+' per case</p></div>'+
      (allowGuide ? '<button class="secondary" type="button" data-action="explain">Explain in Rovo</button>'+
        '<small>Share this estimate with your Same Story Guide for 15 minutes. Rovo may retain the conversation.</small>'+
        '<p id="scenario-status"></p>' : '');
  } catch (error) { target.textContent=error.message; }
}

export function publication(state) {
  if (state.practice) return '';
  if (state.published?.id) return '<p class="published">✓ Acceptance criteria posted to Jira · Comment '+esc(state.published.id)+'</p>';
  if (state.published) return '<p role="status">Posting unconfirmed. Check Jira comments before taking action.</p>';
  if (!state.isOwner) return '';
  return '<details class="tool"><summary>Publish acceptance criteria</summary><p>Preview one Jira comment on <b>'+
    esc(state.issue.key)+'</b>. People who can see this issue may see the comment. Jira may notify watchers.</p>'+
    '<div class="preview">'+criteria(state.fixture).map(line=>'<p>'+esc(line)+'</p>').join('')+'</div>'+
    '<button type="button" data-action="publish">Confirm and post to Jira</button></details>';
}

export function timeline() {
  return '<details class="tool" id="history"><summary>Decision history</summary>'+
    '<div id="timeline" role="status"></div><button class="secondary" data-action="history">Refresh history</button></details>';
}

export async function showHistory(call,target) {
  target.textContent='Loading approvals…';
  try {
    const {entries,complete,truncated,revision}=await call('history');
    target.innerHTML=(!complete?'<p>Indexing earlier decisions. Refresh to continue.</p>':'')+
      (truncated?'<small>Showing the latest 20 approvals.</small>':'')+
      (!entries.length?'<p>No approvals recorded for this issue yet.</p>':'')+
      entries.map((item,i)=>{
        const prior=entries[i+1];
        const rows=compareDecisions(prior,item);
        const count=status=>rows.filter(r=>r.status===status).length;
        const changes=prior ? ['Changed','Added','Removed','Unchanged'].map(status=>count(status)+' '+status.toLowerCase()).join(' · ') :
          'Earliest shown · '+item.cases.length+' approved';
        return '<article class="revision"><div class="eyebrow">'+(i===0 && item.revision===revision ? 'Current · ' : '')+
          esc(new Date(item.approvedAt).toLocaleString())+' · '+esc(item.revision.slice(0,8))+'</div>'+
          '<b>'+esc(item.question)+'</b><p>'+esc(item.note)+'</p><details><summary>'+esc(changes)+'</summary>'+
          rows.map(row=>'<p><b>'+esc(prior?row.status:'Baseline')+'</b> · '+esc(row.input)+'<br>'+
          esc(row.before ?? '—')+' → '+esc(row.after ?? '—')+'</p>').join('')+'</details></article>';
      }).join('')+'<small>Comparisons use the same field names, units and input values. A new or renamed input appears separately.</small>';
  } catch (error) { target.textContent=error.message; }
}

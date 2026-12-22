import {esc} from './workbench.js';

export function queuePanel(project,open) {
  return `<details class="tool queue" id="queue" ${open?'open':''}>
    <summary>Test a queue rule on live Jira items</summary>
    <p>Exclude a label from ${esc(project)}. What should happen to work that nobody has labeled yet?</p>
    <form id="queue-form">
      <div class="queue-fields">
        <label>Label to exclude<input name="label" placeholder="e.g. automated" maxlength="60" autocomplete="off" required></label>
        <label>Items with no labels<select name="intent" required>
          <option value="">Choose the intended outcome</option>
          <option value="keep">Keep in the queue</option>
          <option value="hide">Leave out of the queue</option>
        </select></label>
        <button>Run in Jira</button>
      </div>
      <small>Read only · No AI calls. Both clauses use the same sample of up to 50 visible items, most recently updated first. Older work may differ.</small>
    </form>
    <div role="status" id="queue-output"></div>
  </details>`;
}

function sampleLimit(r) {
  if (r.hasMore) return (r.total===50?'50-item limit reached. ':'')+'Jira has more items. Older results were not checked.';
  if (r.total===50) return '50-item limit reached. Older items may give different results.';
  return 'Only the label clauses were checked. Results apply to this sample.';
}

export function sampleScope(r) {
  const missing=(r.groups || []).filter(g=>!g.total).map(g=>g.label);
  const capped=r.total===50 || r.hasMore;
  return `<div class="sample-scope ${capped || missing.length?'partial':''}">
    <div><b>${esc(r.project)} · ${r.total} recent visible ${r.total===1?'item':'items'}</b>
      <time datetime="${esc(r.checkedAt)}">${esc(new Date(r.checkedAt).toLocaleString())}</time></div>
    <span>${esc(sampleLimit(r))}</span>
    ${missing.length?`<strong>Untested · ${missing.map(esc).join(' · ')}</strong>`:''}
  </div>`;
}

export function queueBrief(r,keep) {
  const chosen=keep?'inclusive':'original';
  return [
    'Queue review · '+r.project+' · '+r.checkedAt,
    'Exclude '+r.label+'. '+(keep?'Keep':'Leave out')+' items with no labels.',
    'Same '+r.total+' recent items visible to the reviewer. Limit 50. Label clauses only.',
    sampleLimit(r),
    'Original returned '+r.original+'. Including empty labels returned '+r.inclusive+'.',
    ...r.groups.map(g=>g.label+' — '+(g.total?g[chosen]+' of '+g.total+' included':'untested')),
    r.confirmsEmpty?'Matches the empty-label choice — '+(keep?r.withEmpty:r.negative):
      r.consistent===false?'No recommendation. Jira results conflict with the label checks.':
      'No recommendation. No unlabeled item was available to distinguish the rules.',
    'Snapshot only. Recheck before changing a saved filter.'
  ].join('\n');
}

function audit(r,keep) {
  if (!r.groups) return '';
  const coverage=r.groups.filter(g=>g.total).length;
  const rows=r.groups.map((g,i)=>{
    const expected=i===0?keep:i===2;
    const example=r.controls.find(c=>c.label===g.label);
    const actual=g[keep?'inclusive':'original'];
    return `<tr><th scope="row">${esc(g.label)}</th><td>${expected?'Keep':'Exclude'}</td>
      <td>${g.total?actual+' / '+g.total:'Untested'}</td><td>${example?`<button type="button" class="secondary" data-issue="${esc(example.key)}">${esc(example.key)}</button>`:'—'}</td></tr>`;
  }).join('');
  return `<div class="audit">
    <div class="queue-line"><b>Check the decision · ${coverage} of 3 label groups seen</b>
    <button type="button" class="secondary" data-flip>${keep?'Try leaving out unlabeled work':'Try keeping unlabeled work'}</button></div>
    <p>Same ${r.total} items. Only your choice changes. Run in Jira again for fresh data.</p>
    ${r.consistent===false?'<p role="alert" class="fail">The observed results conflict with the label checks. Review the issues before applying either clause.</p>':''}
    <div class="audit-table"><table><thead><tr><th>Label group</th><th>Your intent</th><th>Included</th><th>Inspect</th></tr></thead><tbody>${rows}</tbody></table></div>
    <details><summary>Decision brief · no issue keys or titles</summary>
      <textarea readonly rows="9" aria-label="Queue decision brief">${esc(queueBrief(r,keep))}</textarea>
      <button type="button" class="secondary" data-brief>Copy brief</button><span class="copy-status" role="status"></span>
    </details></div>`;
}

export function queueResult(result,keep) {
  const {label,original,inclusive,total,negative,withEmpty,confirmsEmpty,added,removed,controls}=result;
  const changed=added.length+removed.length;
  const row=(name,count,code,chosen)=>`<div class="queue-side ${chosen?'chosen':''}">
    <div class="queue-line"><b>${name}</b><strong>${count} / ${total}</strong></div>
    <progress aria-label="${name}" value="${count}" max="${total}"></progress>
    <code>${esc(code)}</code>
    ${chosen?'<span class="queue-choice">Matches your choice for empty labels</span>':''}
  </div>`;
  const links=(keys,title)=>keys.length?`<details><summary>${title} · ${keys.length}</summary><div class="actions">
    ${keys.map(k=>`<button type="button" class="secondary" data-issue="${esc(k)}">${esc(k)}</button>`).join('')}</div></details>`:'';
  const sample=controls.find(c=>c.label==='No labels');
  return `<section class="queue-result">
    ${sampleScope(result)}
    <h2>${confirmsEmpty?'The empty check adds '+changed+' unlabeled '+(changed===1?'item':'items'):
      result.consistent===false?'Check the unexpected Jira results':'Same items in this sample only'}</h2>
    <p>${confirmsEmpty?(keep?'The original exclusion drops work you wanted to keep.':'The original exclusion keeps unlabeled work out, as requested.'):
      result.consistent===false?'No recommendation. Check the label groups below.':
      'No unlabeled work appeared here. The rules can still disagree on an unlabeled item.'}</p>
    <div class="sides">${row('Original exclusion',original,negative,confirmsEmpty&&!keep)}${row('Include empty labels',inclusive,withEmpty,confirmsEmpty&&keep)}</div>
    ${confirmsEmpty&&sample?`<div class="queue-line witness"><span><b>${esc(sample.key)}</b> has no labels. The original drops it. The second clause keeps it.</span><button type="button" class="secondary" data-issue="${esc(sample.key)}">Open ${esc(sample.key)}</button></div>`:''}
    ${audit(result,keep)}
    ${links(added,'Newly included')}${links(removed,'Newly excluded')}
    ${controls.some(c=>c.label==='Contains '+label)?'':'<p class="stamp">The excluded label did not appear in this sample. Its exclusion remains untested.</p>'}
    <small>Before changing a saved filter, check both clauses against the full queue in Jira.</small>
  </section>`;
}

export function mountQueue(panel,call) {
  const form=panel.querySelector('form'),out=panel.querySelector('#queue-output'),button=form.querySelector('button');
  let run=0,latest=null;
  form.addEventListener('input',()=>{run++;latest=null;out.replaceChildren();button.disabled=false;});
  out.addEventListener('click',async event=>{
    if (!latest) return;
    if(event.target.closest('[data-flip]')) {
      const intent=form.elements.intent,keep=intent.value!=='keep';
      intent.value=keep?'keep':'hide';
      const before=out.querySelector('[data-flip]').getBoundingClientRect().top;
      out.innerHTML=queueResult(latest,keep);
      const next=out.querySelector('[data-flip]');
      next.focus({preventScroll:true});
      window.scrollBy(0,next.getBoundingClientRect().top-before);
    } else if(event.target.closest('[data-brief]')) {
      const area=out.querySelector('textarea'),status=out.querySelector('.copy-status');
      try {await navigator.clipboard.writeText(area.value);status.textContent=' Copied.';}
      catch {area.focus();area.select();status.textContent=' Selected. Use your copy shortcut.';}
    }
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(button.disabled)return;
    const data=new FormData(form),id=++run;
    latest=null;button.disabled=true;
    out.textContent='Jira is comparing both clauses on the same items…';
    try {
      const result=await call('queueCheck',{label:data.get('label').trim()});
      if(id!==run || !out.isConnected)return;
      latest=result;
      out.innerHTML=queueResult(result,data.get('intent')==='keep');
    } catch(error) {
      if(id===run)out.textContent=error.message;
    } finally {if(id===run)button.disabled=false;}
  });
}

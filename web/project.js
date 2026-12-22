import { esc } from './workbench.js';
import { conflictCards } from './evidence.js';
import { comparePolicies } from '../src/evidence.js';
import { supportPanel, supportForm, supportAnswer } from './support.js';
import {queuePanel, mountQueue} from './queue.js';

const filters = [
  ['All decisions',()=>true],
  ['Issues in conflict',r=>r.conflict],
  ['Needs review',r=>r.needsReview],
  ['Awaiting reviewer',r=>r.awaitingPeer],
  ['No test report',r=>r.untested],
  ['Approved',r=>r.approved]
];

export async function mountProject(app,call,router) {
  let data, filter=0, search='', sequence=0, caseSequence=0;
  const meter=()=>`<div class="usage">
    <div><div class="eyebrow">Forge AI · Site allowance</div>
    <strong>${data.budget.used} / ${data.budget.limit} calls today</strong>
    <p>Resets at midnight UTC. Separate from Rovo credits.</p></div>
    ${data.admin?`<details><summary>Manage cap</summary><form id="limit">
      <label>Daily call cap for this installation<input type="number" name="limit" value="${data.budget.limit}" min="0" max="6" step="1" required></label>
      <button>Save cap</button></form>
      <small>Set 0 to pause paid model calls across all projects. Existing decisions and deterministic checks remain available. This limits calls, not token costs.</small></details>`:''}
  </div>`;
  function results() {
    const query=search.toLowerCase().trim();
    const items=data.rows.filter(row=>filters[filter][1](row) && (row.key+' '+row.title).toLowerCase().includes(query));
    app.querySelector('#filters').innerHTML=filters.map(([name,test],i)=>
      '<button class="metric" aria-pressed="'+(filter===i)+'" data-filter="'+i+'"><span>'+name+'</span><b>'+
      data.rows.filter(test).length+'</b></button>').join('');
    app.querySelector('#results').innerHTML=items.length?items.map(row=>`
      <article class="decision-row">
        <button class="issue-link" data-issue="${esc(row.key)}"><b>${esc(row.key)}</b> ${esc(row.title)}</button>
        <div><span class="badge ${row.needsReview?'attention':row.approved?'good':''}">${esc(row.stage)}</span>
          ${row.conflict?'<small class="fail">Policy conflict</small>':''}
          ${row.approved?'<small>'+row.count+(row.count===1?' example':' examples')+(row.posted?' · Posted':'')+'</small><small>'+esc(row.peer||'')+'</small>':''}</div>
        <div class="${row.failed?'fail':''}">${esc(row.test || '—')}</div>
      </article>`).join(''):`<div class="empty"><h3>${data.rows.length?'No matching decisions':'No reviews in this project yet'}</h3>
      <p>${data.rows.length?'Change the filter or search.':'Open a work item and choose Same Story? in View app actions.'}</p>
      ${data.rows.length?'':'<ol class="start-list"><li><b>Try it privately</b> Choose the sample policy to compare two checkout rules without AI credits.</li><li><b>Check your own story</b> Choose a work item with a concrete decision. Answer the cases before revealing the other prediction.</li><li><b>Return here</b> Look up an approved answer, scan for differences and see which decisions need a second review.</li></ol>'}</div>`;
  }
  function draw() {
    app.innerHTML=`<section class="dashboard"><header class="mast"><div><div class="eyebrow">${esc(data.project)} · Same Story?</div>
      <h1>Policy decisions</h1><p>Find an approved answer or review a change before rollout.</p></div>
      <button class="secondary" data-reload>Refresh</button></header>
      ${queuePanel(data.project,!data.rows.length)}
      <div id="support"></div>
      <h2 class="overview-title">Project overview</h2>
      <div id="filters" class="metrics" aria-label="Filter decisions"></div>
      <div id="conflicts"></div>
      <div class="search-row"><input type="search" placeholder="Search by issue or title" aria-label="Search by issue or title" value="${esc(search)}">
      <small id="coverage">Reviews you can access</small></div>
      <div class="decision-row column-labels"><span>Work item</span><span>Decision</span><span>Implementation</span></div>
      <div id="results" aria-live="polite"></div>
      <small>Live JQL checks cover label clauses only. Imported reports are unverified. Simulations and private practice are excluded.</small>
      <div id="meter">${meter()}</div><div role="status" id="feedback"></div></section>`;
    mountQueue(app.querySelector('#queue'),call);
    results();
  }
  async function fetchProject(current) {
    const first=await call('project',{});
    const seen=new Set();
    let next=first.next;
    while(next) {
      if (sequence!==current) return;
      if (seen.has(next)) throw Error('Could not finish loading. Refresh the dashboard.');
      seen.add(next);
      const page=await call('project',{cursor:next});
      next=page.next;
      first.rows.push(...page.rows);
    }
    return first;
  }
  function updateRows() {
    const scan=comparePolicies(data.rows.flatMap(r=>r.policy||[]));
    for(const row of data.rows) if(scan.keys.includes(row.key)) {row.conflict=true;row.needsReview=true;}
    const conflicts=app.querySelector('#conflicts');
    conflicts.innerHTML=data.rows.length?conflictCards(scan):'';
    conflicts.hidden=Boolean(app.querySelector('.support[open]'));
    results();
    app.querySelector('#coverage').textContent='Updated '+new Date().toLocaleTimeString()+' · Visible reviews only';
  }
  async function refresh() {
    const current=++sequence;
    app.innerHTML='<p class="notice" role="status">Checking project access and decisions…</p>';
    try {
      const first=await fetchProject(current);
      if (sequence!==current) return;
      data=first;
      draw();
      app.querySelector('#support').innerHTML=supportPanel(data.rows);
      app.querySelector('.support')?.addEventListener('toggle',event=>{
        app.querySelector('#conflicts').hidden=event.target.open;
      });
      updateRows();
    } catch(error) {
      if (sequence===current) app.innerHTML='<div class="notice" role="alert">'+esc(error.message)+'</div><button data-reload>Retry</button>';
    }
  }
  app.addEventListener('click',async event=>{
    const b=event.target.closest('button');
    if (!b) return;
    if ('reload' in b.dataset) return refresh();
    if ('filter' in b.dataset) {
      const panel=app.querySelector('.support');
      if (panel) panel.open=false;
      filter=Number(b.dataset.filter);results();app.querySelector('[data-filter="'+filter+'"]').focus();
    }
    const issue = b.dataset.issue || b.dataset.openIssue;
    if (issue) await router.navigate('/browse/'+encodeURIComponent(issue));
  });
  app.addEventListener('input',event=>{
    if(event.target.type==='search'){search=event.target.value;results();}
    if(event.target.closest('#support')) {
      caseSequence++;
      app.querySelector('#answer').replaceChildren();
    }
  });
  app.addEventListener('change',event=>{
    if(event.target.id==='support-policy') {
      const row=data.rows.find(r=>r.key===event.target.value);
      app.querySelector('#support-form').innerHTML=supportForm(row);
    }
  });
  app.addEventListener('submit',async event=>{
    if(event.target.id==='check-case') {
      event.preventDefault();
      const key=app.querySelector('#support-policy').value;
      const row=data.rows.find(r=>r.key===key);
      const target=app.querySelector('#answer');
      const form=new FormData(event.target);
      const input=Object.fromEntries(row.lookup.fields.map((f,i)=>{
        const v=form.get('f'+i);
        return [f.id,f.type==='integer'?Number(v):v];
      }));
      const check=++caseSequence, current=sequence;
      const button=event.target.querySelector('button');
      button.disabled=true;
      target.textContent='Rechecking Jira access, approval and conflicts…';
      try {
        const latest=await fetchProject(current);
        if (current!==sequence || check!==caseSequence) return;
        target.innerHTML=supportAnswer(latest.rows,key,row.lookup.roundId,input);
        data.rows=latest.rows;
        updateRows();
        if (!latest.rows.some(r=>r.key===key && r.lookup?.roundId===row.lookup.roundId)) {
          app.querySelector('#support-form').replaceChildren();
        }
        target.tabIndex=-1;
        target.focus();
      } catch(error) {
        if (check===caseSequence) target.textContent=error.message;
      } finally {button.disabled=false;}
      return;
    }
    if(event.target.id!=='limit') return;
    event.preventDefault();
    const target=app.querySelector('#feedback');
    const limit=Number(new FormData(event.target).get('limit'));
    event.target.querySelector('button').disabled=true;
    try {
      data.budget=await call('limit',{limit});
      app.querySelector('#meter').innerHTML=meter();
      target.textContent='Saved the installation limit of '+limit+' calls per UTC day.';
    } catch(error){target.textContent=error.message;event.target.querySelector('button').disabled=false;}
  });
  await refresh();
}

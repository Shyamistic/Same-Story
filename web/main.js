import './style.css';
import { reviewBox, liveForm, testEvidence, conflictCards } from './evidence.js';
import { comparePolicies } from '../src/evidence.js';
import { previewBox, previewResult, readPolicies, approvalPreview } from './rollout.js';
import { calculator, calculate, publication, timeline, showHistory } from './review.js';
import { workbench, showImpact, checkScenario, boundaryOrders } from './workbench.js';
import { decisionBrief } from '../src/decision.js';
import { createDemo } from './demo.js';

const app = document.getElementById('app');
const demo = import.meta.env.DEV || import.meta.env.MODE === 'demo';
const call = demo ? createDemo() : (action, payload) =>
  import('./forge.js').then(({ invoke }) => invoke(action, payload));

let snapshot;
let active = false;
let timer;
let errorMessage = '';
let extras = [];
let pendingApproval;
let previewControls;

const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function outcomeLabel(packet, id) {
  if (id === 'unsure') return 'Need clarification';
  return packet.outcomes.find(outcome => outcome.id === id)?.label ?? 'No answer';
}

function inputList(packet, values) {
  return '<dl class="inputs">' + packet.fields.map(field =>
    '<div><dt>' + escape(field.label) + '</dt><dd>' + escape(values[field.id]) +
    (field.unit ? ' <span>' + escape(field.unit) + '</span>' : '') + '</dd></div>').join('') + '</dl>';
}

function options(packet, selected, abstain) {
  const choices = abstain ? [...packet.outcomes, { id: 'unsure', label: 'Need clarification' }] : packet.outcomes;
  return '<option value=""' + (!selected ? ' selected' : '') + '>Choose an outcome</option>' +
    choices.map(choice => '<option value="' + escape(choice.id) + '"' +
      (selected === choice.id ? ' selected' : '') + '>' + escape(choice.label) + '</option>').join('');
}

function readerComparison(state, c) {
  const own = state.own?.find(answer => answer.caseId === c.id)?.outcome;
  return '<dl class="readers"><div><dt>Your answer</dt><dd>' + escape(outcomeLabel(state.packet, own)) +
    '</dd></div>' + state.readers.map(reader => {
      const answer = reader.answers.find(item => item.caseId === c.id);
      const mismatch = own && answer?.outcome && own !== 'unsure' && answer.outcome !== 'unsure' && own !== answer.outcome;
      return '<div><dt>' + escape(reader.label) + ' <span>' + escape(reader.model) + '</span></dt><dd>' +
        escape(outcomeLabel(state.packet, answer?.outcome)) + (mismatch ? '<strong>Different answer</strong>' : '') +
        (answer?.reason ? '<p>' + escape(answer.reason) + '</p>' : '') + '</dd></div>';
    }).join('') + '</dl>';
}

function caseCard(state, c, index) {
  const review = state.answered;
  const chosen = state.own?.find(a => a.caseId === c.id)?.outcome;
  return '<fieldset class="case"><legend>Case ' + (index + 1) + '</legend>' +
    inputList(state.packet, c.values) + (review ? readerComparison(state, c) : '') +
    '<label>' + (review ? 'Outcome to approve' : 'What should happen?') +
    '<select name="' + escape(c.id) + '" required>' + options(state.packet, review ? chosen : '', !review) +
    '</select></label></fieldset>';
}

function labelProbe(state) {
  if (!state.filter) return '';
  return '<section class="notice"><h3>Check the label clauses in Jira</h3><p>Test just the label condition on ' +
    escape(state.issue.key) + '. This leaves your filters and issues unchanged.</p>' +
    '<button type="button" class="secondary" data-action="probe">Check this issue in Jira</button>' +
    '<div id="label-result" role="status"></div></section>';
}

function fixtureMarkup(state) {
  const { fixture, packet } = state;
  const jump=(id,label)=>'<button type="button" class="jump" data-jump="'+id+'">'+escape(label)+'</button>';
  const links=state.practice?'':'<nav class="jump-list" aria-label="Decision sections">'+
    (state.filter?jump('recent-preview','Live preview'):'')+
    (state.report?jump('report-title','Test report'):'')+
    (state.peer?jump('second-review','Second review'):'')+
    jump('conflict-scan','Conflicts')+jump('impact-calculator','Impact')+jump('history','History')+'</nav>';
  return '<section class="fixture"><div class="decision"><div class="eyebrow">Approved decision · ' +
    escape(new Date(fixture.approvedAt).toLocaleDateString()) + '</div><h2>' + escape(fixture.question) +
    '</h2><p>' + escape(fixture.note) + '</p></div>' + links +
    '<h3 class="examples-title">Approved examples <span>'+fixture.cases.length+'</span></h3>'+
    fixture.cases.map(c => '<div class="approved-case">' + inputList(packet, c.input) +
      '<p>→ <strong>' + escape(outcomeLabel(packet, c.expected)) + '</strong></p></div>').join('') +
    previewBox(state) + testEvidence(state,outcomeLabel) + liveForm(state) + reviewBox(state,inputList,options,outcomeLabel) + scanBox(state) +
    '<div class="actions"><button data-action="brief">Copy decision brief</button>' +
    (state.practice ? '' : '<button class="secondary" data-action="rovo">Ask Same Story Guide</button>') +
    '</div><div id="brief-status" role="status"></div>' +
    (state.isOwner && state.own && state.readers.length ?
      '<details class="history"><summary>Review original answers</summary>' +
      '<p>Only you can see this comparison. Examples added after reveal were excluded from the blind round.</p>' +
      packet.cases.map((c, i) => '<section><h3>Case ' + (i + 1) + '</h3>' + inputList(packet, c.values) +
        readerComparison(state, c) + '<p>Approved · <b>' +
        escape(outcomeLabel(packet, fixture.cases.find(row => row.id === c.id)?.expected)) + '</b></p></section>').join('') +
      '</details>' : '') +
    publication(state) + calculator() + labelProbe(state) + workbench(state) +
    '<section class="engineering"><h3>Implementation check</h3>' +
    (state.practice ? '<p>Sample checkout · '+escape(fixture.revision)+' · Only the '+fixture.cases.length+' approved '+(fixture.cases.length===1?'example is':'examples are')+' tested. The ten preview orders are separate.</p>' :
      state.spec ? '<p>Compare proposed rules with your approved examples. Production code is checked separately.</p>' : '') +
    '<div class="actions">' +
    (state.spec ? '<button data-action="verify">' + (state.practice ? 'Run both checkout implementations' : 'Test proposed rules') + '</button>' : '') +
    '<button class="secondary" data-action="download">Download test fixture</button>' +
    (state.practice ? '' : '<button class="secondary" data-action="copy-mcp">Copy MCP prompt</button>') +
    '</div><div id="verification" aria-live="polite"></div>' +
    '<details class="fixture-json"><summary>View or copy fixture JSON</summary>' +
    '<textarea aria-label="Approved fixture JSON" rows="9" readonly>' +
    escape(JSON.stringify(fixture, null, 2)) + '</textarea>' +
    '<button class="secondary" data-action="copy-fixture">Copy fixture JSON</button>' +
    '<p id="fixture-copy-status" aria-live="polite"></p></details>' +
    (!state.practice && state.isOwner ? '<label class="report-upload">Import a test run from the CLI<input type="file" accept=".json,application/json" id="report"></label>' +
      '<details class="fixture-json"><summary>Paste a test report</summary>' +
      '<form id="paste-report"><label>Report JSON<textarea name="report" rows="6" maxlength="30000" required></textarea></label>' +
      '<div class="actions"><button type="submit" class="secondary">Import pasted report</button></div></form></details>' : '') +
    '</section></section>';
}

function scanBox(state) {
  if (state.practice || demo) return '';
  return '<details class="tool" id="conflict-scan" '+(state.proposal?'open':'')+'><summary>Check for policy conflicts</summary>'+
    '<div id="scan-result" role="status"></div><button class="secondary" data-action="scan">Scan project</button></details>';
}
async function scanProject() {
  const target=document.getElementById('scan-result');
  if (!target) return;
  target.textContent='Checking current examples you can access…';
  const key=snapshot.issue.key;
  try {
    const rows=await readPolicies(call,target);
    target.innerHTML=rows.some(r=>r.issueKey===key)?conflictCards(comparePolicies(rows,key),key):
      'This issue is not in the project index yet. Try scanning again shortly.';
  } catch(e) {target.textContent=e.message;}
}

function clearApproval() {
  pendingApproval=null;
  document.getElementById('approval-preview')?.replaceChildren();
}

async function reviewApproval(payload) {
  clearApproval();
  const panel=document.createElement('section');
  panel.className='tool';
  panel.textContent='Comparing your selections with visible policies…';
  document.getElementById('approval-preview').append(panel);
  try {
    const rows=await readPolicies(call,panel);
    if (!panel.isConnected) return;
    panel.innerHTML=approvalPreview(snapshot,payload,rows);
    pendingApproval=payload;
    revealSection(panel.querySelector('h3'),true);
  } catch(error) {
    panel.textContent='Approval paused. '+error.message+' Check your choices and retry.';
  }
}

function roundMarkup(state) {
  if (state.fixture) return fixtureMarkup(state);
  const proposal=state.proposal?'<section class="notice"><b>Shared proposal · Not approved</b><p>'+escape(state.proposal.note)+'</p>'+
    state.proposal.cases.map(c=>inputList(state.packet,c.input)+'<b>'+escape(outcomeLabel(state.packet,c.expected))+'</b>').join('')+
    (state.isOwner?'<div><button class="secondary" data-action="withdraw">Withdraw proposal</button></div>':'')+'</section>'+scanBox(state):'';
  if (!state.isOwner && proposal) return proposal;
  if (!state.isOwner) return '<p>The person who started this round can answer and approve its cases.</p>' +
    '<button class="secondary" data-action="load">Refresh</button>';
  if (!state.readerAvailable) return '<h2>Waiting for a reader</h2><p>' + escape(state.readerError) +
    '</p><div class="actions"><button data-action="retryReader">Retry prediction</button>' +
    '<button class="secondary" data-action="copy-mcp">Copy MCP prompt</button>' +
    '<button class="secondary" data-action="load">Refresh predictions</button></div><p id="verification" aria-live="polite"></p>';
  return proposal+'<div class="round"><div class="round-heading"><div class="eyebrow">' +
    (state.answered ? 'Compare answers' : 'Independent review') + '</div><h2>' + escape(state.packet.question) + '</h2><p>' +
    (state.answered ? 'Review the difference and record the behavior this story requires.' :
      'Choose the expected behavior before revealing the other reader’s answers.') + '</p></div>' +
    (!state.answered && state.hasExternal ? '<p class="stamp">MCP prediction received</p>' : '') +
    '<form id="cases">' + state.packet.cases.map((c, i) => caseCard(state, c, i)).join('') + '</form>' +
    (state.answered ? previewBox(state) + labelProbe(state) + workbench(state) + '<div id="extras"></div><label>Decision note<textarea form="cases" name="note" rows="3" maxlength="500" required placeholder="Explain how to handle these cases and why"></textarea></label>' : '') +
    (state.answered && state.readings.length ? '<details><summary>Possible readings</summary><ul>' +
      state.readings.map(item => '<li>' + escape(item.assumption) + ' <q>' + escape(item.source) + '</q></li>').join('') + '</ul></details>' : '') +
    (state.answered && !state.practice && !demo ? '<details class="tool"><summary>Check a proposed change</summary><p>Share the selected outcomes and note with issue readers and Same Story Guide. Proposals have no automatic expiry. Your original answers stay private.</p><button form="cases" type="submit" value="propose">Share proposal and scan</button></details>' : '')+
    (state.answered && state.practice ? '<p id="practice-count" role="status" class="notice"></p>' : '')+
    '<div class="actions"><button form="cases" type="submit" id="decision-next">' + (state.answered ? (state.practice || demo ? 'Approve examples' : 'Review before approval') : 'Lock answers and reveal') + '</button>' +
    (!state.practice && !state.answered ? '<button type="button" class="secondary" data-action="copy-mcp">Copy MCP prompt</button>' : '') +
    '</div><div id="approval-preview" aria-live="polite"></div><p id="verification" aria-live="polite"></p></div>';
}

function body(state) {
  if (!state) return errorMessage ? '<button data-action="load">Retry loading</button>' : '<p role="status">Loading Jira issue…</p>';
  if (state.state === 'ready') return roundMarkup(state);
  if (state.state === 'label-check') return '<div class="hero"><div class="eyebrow">Jira label filter</div>' +
    '<h2>Which items should stay in the results?</h2><p>Check the exclusion of <code>' + escape(state.label) +
    '</code> within ' + escape(state.scope) + '. Compare three label combinations with a simulated JQL clause, then verify the clause on this issue.</p></div>' +
    '<button data-action="label-check">Check label exclusion</button><p class="hint">No AI calls. No saved filter changes.</p>';
  if (state.state === 'pending') return '<div class="notice" role="status"><strong>Checking the story</strong>' +
    '<p>Generating boundary cases and recording an independent prediction.</p></div>';
  if (state.state === 'unsupported') return '<div class="notice"><strong>No decision rule to test</strong><p>' +
    escape(state.reason) + '</p></div><button class="secondary" data-action="load">Refresh issue</button>';
  if (state.state === 'error') return '<div class="notice" role="alert"><p>' + escape(state.message) +
    '</p></div><button data-action="retry">Retry</button>';
  return (state.state === 'stale' ? '<div class="notice">The issue changed. Start a new round for this revision.</div>' :
    '<div class="hero"><div class="eyebrow">Policy review</div><h2>Would you give the same customer the same answer?</h2>' +
    '<p>Answer a real example privately, compare it with an independent reader, then decide what your team should do.</p></div>') +
    '<button data-action="start">' + (demo ? 'Try the checkout example' : 'Generate cases') + '</button>' +
    '<p class="hint">' + (demo ? 'Offline demo · Sample checkout code is the second reader.' :
      'Generates up to three billed Forge LLM calls. Opening a saved round and exploring scenarios use no model calls.') + '</p>';
}

function progress(state) {
  const position = state.fixture ? 3 : state.answered ? 2 : state.state === 'ready' ? 1 : 0;
  return '<ol class="steps" aria-label="Decision progress">' +
    ['Story', 'Predict', 'Compare', 'Decision'].map((title, i) =>
      '<li ' + (position === i ? 'aria-current="step"' : position > i ? 'class="done"' : '') +
      '><span>' + (position > i ? '✓' : i + 1) + '</span>' + title + '</li>').join('') + '</ol>';
}

function render() {
  pendingApproval=null;
  previewControls=null;
  app.innerHTML = '<section class="shell"><header><div><h1><svg viewBox="0 0 36 36" width="30" height="30" aria-hidden="true">' +
    '<rect width="36" height="36" rx="10" fill="#104b46"/><path d="M8 10h5l7 8h8M8 26h5l7-8" stroke="#91f4c8" stroke-width="3" fill="none"/>' +
    '<circle cx="27" cy="18" r="3.5" fill="white"/></svg>Same Story?</h1>' +
    (snapshot?.issue ? '<p class="issue-title"><strong>' + escape(snapshot.issue.key) + '</strong> ' +
      escape(snapshot.issue.summary) + '</p>' : '') + '</div>' +
    (snapshot?.practice && !demo ? '<button class="secondary" data-action="leave">Back to Jira story</button>' :
      demo ? '<span class="demo-label">Local example</span>' :
      '<button class="secondary" data-action="load">Refresh</button>') + '</header>' +
    (snapshot?.practice && !demo ? '<p class="notice"><b>Private practice · 24 hours</b> · Only you can see this sample. It leaves the Jira decision unchanged and uses no AI calls.</p>' :
      !demo && snapshot?.issue && snapshot.state !== 'pending' ? '<details class="practice"><summary>Try a sample policy in Jira · No AI credits</summary>' +
      '<p>Compare two checkout implementations using your own free shipping threshold. Your sample is private and expires after 24 hours. Save any unfinished review first.</p>' +
      '<form id="practice"><label>Free shipping threshold (USD)<input name="threshold" type="number" min="20" max="200" required value="50"></label>' +
      '<button>Start private sample</button></form></details>' : '') +
    (snapshot?.issue ? (snapshot.fixture?'':progress(snapshot)) + '<details class="story"' +
      (['idle','stale'].includes(snapshot.state) ? ' open' : '') + '><summary>Jira story</summary><p>' +
      escape(snapshot.issue.story) + '</p></details>' : '') +
    (errorMessage ? '<p class="error" role="alert">' + escape(errorMessage) + '</p>' : '') + body(snapshot) +
    (snapshot?.issue && !demo && !snapshot.practice && snapshot.state !== 'pending' ? timeline() : '') + '</section>';
  document.getElementById('history')?.addEventListener('toggle', event => {
    if (event.target.open) showHistory(call, document.getElementById('timeline'));
  });
  renderExtras();
  if (snapshot?.proposal) scanProject();
  else document.getElementById('conflict-scan')?.addEventListener('toggle',e=>{if(e.target.open) scanProject();});
}

function renderExtras() {
  clearApproval();
  const target = document.getElementById('extras');
  if (!target) return;
  const count = document.getElementById('practice-count');
  const total = snapshot.packet.cases.length + extras.length;
  if (count) count.textContent = 'Approve '+total+(total===1?' example':' examples')+' in private practice. Only you can see these examples and your note. Practice expires after 24 hours.';
  target.innerHTML = extras.map(({ input, expected }, i) =>
    '<fieldset class="case"><legend>Additional example ' + (i + 1) + ' · Added after reveal</legend>' +
    inputList(snapshot.packet, input) + '<label>Outcome to approve<select form="cases" data-extra="' + i +
    '" name="extra_' + i + '" required>' + options(snapshot.packet, expected, false) +
    '</select></label><div class="actions"><button type="button" class="secondary" data-action="remove" data-index="' +
    i + '">Remove example</button></div></fieldset>').join('');
}

// Keep the heading in view below Jira's fixed navigation when the Forge
// iframe grows. Wait for the next layout before positioning the result.
function revealSection(heading, resized=false) {
  if (!heading) return;
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
  const align=()=>{
    if (heading.isConnected && document.activeElement===heading)
      heading.scrollIntoView({block:'center',inline:'nearest'});
  };
  requestAnimationFrame(align);
  // Jira adjusts the parent scroll position after Forge reports a new frame
  // height. Restore the requested heading once, unless the reader moved on.
  if (resized) {
    const cancel=()=>{clearTimeout(again);cleanup();};
    const events=['wheel','pointerdown','keydown','touchstart'];
    const cleanup=()=>events.forEach(e=>window.removeEventListener(e,cancel,true));
    const again=setTimeout(()=>{cleanup();align();},650);
    events.forEach(e=>window.addEventListener(e,cancel,{capture:true,passive:true}));
  }
}

async function manage(action, payload = {}) {
  if (active) return;
  active = true;
  const draft = app.querySelector('#cases') ? new FormData(app.querySelector('#cases')) : null;
  const previous = snapshot;
  clearTimeout(timer);
  errorMessage = '';
  app.querySelectorAll('button').forEach(button => { button.disabled = true; });
  app.setAttribute('aria-busy', 'true');
  try {
    if (action === 'practice') snapshot = await call('practice', { action: 'start', threshold: payload.threshold });
    else if (snapshot?.practice && !demo && action !== 'leave') {
      snapshot = await call('practice', { ...payload, action, roundId: snapshot.packet.roundId });
    } else snapshot = await call(action === 'leave' ? 'load' : action === 'retry' ? 'start' : action,
      action === 'retry' ? { ...payload, retry: true } : payload);
    if (previous?.packet?.roundId !== snapshot.packet?.roundId || snapshot.fixture) extras = [];
    if (snapshot.proposal && snapshot.isOwner && snapshot.spec) {
      extras=snapshot.proposal.cases.slice(snapshot.packet.cases.length);
    }
  } catch (error) {
    errorMessage = error?.message || 'Could not complete the request. Try again.';
  } finally {
    active = false;
    app.removeAttribute('aria-busy');
    render();
    if (!errorMessage && action === 'liveReport') revealSection(document.getElementById('report-title'),true);
    if (!errorMessage && action === 'peer') {
      const review = document.getElementById('second-review');
      if (review) {
        review.open = true;
        revealSection(review.querySelector('summary'));
      }
    }
    if (!draft && snapshot?.proposal && snapshot.isOwner) {
      const form=app.querySelector('#cases');
      if(form) {
        form.elements.namedItem('note').value=snapshot.proposal.note;
        for(const c of snapshot.proposal.cases) {
          const field=form.elements.namedItem(c.id);
          if(field) field.value=c.expected;
        }
      }
    }
    if (draft && previous?.packet?.roundId === snapshot?.packet?.roundId && previous?.answered === snapshot?.answered) {
      const form = app.querySelector('#cases');
      for (const [key, value] of draft) {
        const control = form?.elements.namedItem(key);
        if (control) control.value = value;
      }
    }
  }
  if (snapshot?.state === 'pending') timer = setTimeout(() => manage('load'), errorMessage ? 5000 : 2300);
}

function download(fixture) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(fixture, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fixture.issueKey + '-acceptance.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

app.addEventListener('click', async event => {
  const section=event.target.closest('button[data-jump]')?.dataset.jump;
  if (section) {
    const target=document.getElementById(section);
    if (!target) return;
    if (target.tagName==='DETAILS') target.open=true;
    const heading=target.querySelector('summary,h3') || target;
    revealSection(heading);
    return;
  }
  const issue = event.target.closest('button[data-open-issue]')?.dataset.openIssue;
  if (issue && !active && !demo) {
    const { router } = await import('./forge.js');
    await router.navigate('/browse/' + encodeURIComponent(issue));
    return;
  }
  const action = event.target.closest('button[data-action]')?.dataset.action;
  if (!action || active) return;
  if (action==='cancel-approval') {
    clearApproval();
    document.getElementById('cases').querySelector('select').focus();
    return;
  }
  if (action==='confirm-approval') {
    const ack=document.getElementById('review-conflict');
    if (!pendingApproval || (ack && !ack.checked)) return;
    return manage('approve',{...pendingApproval,confirmed:true});
  }
  if (action==='preview-labels') {
    const target=document.getElementById('reach-result');
    const button=event.target.closest('button');
    previewControls=null;
    button.disabled=true;
    target.textContent='Running both clauses in Jira…';
    try {
      const result=await call('previewLabels',{roundId:snapshot.packet.roundId});
      if (!target.isConnected) return;
      target.innerHTML=previewResult(result,snapshot);
      revealSection(target.querySelector('.reach-count'),true);
      previewControls=result.controls;
      button.textContent='Refresh preview';
    } catch(error) {target.textContent=error.message;}
    finally {button.disabled=false;}
    return;
  }
  if (action==='fill-controls' && previewControls?.length===3) {
    const form=document.getElementById('live-report');
    form.closest('details').open=true;
    form.elements.keys.value=previewControls.map(c=>c.key).join(', ');
    form.elements.keys.focus();
    return;
  }
  if (action==='scan') return scanProject();
  if (action==='withdraw') return manage('withdraw',{roundId:snapshot.packet.roundId});
  if (['start','retry','retryReader'].includes(action) && !demo) {
    const button=event.target.closest('button');
    const state=snapshot;
    const display=document.createElement('div');
    display.className='budget notice';
    display.textContent='Checking model allowance…';
    button.replaceWith(display);
    try {
      const {remaining,limit,used}=await call('budget');
      const reader=action==='retryReader';
      const allowed=remaining >= (reader?1:2);
      display.innerHTML='<b>'+used+' of '+limit+' daily model calls used</b><p>'+
        (allowed ? 'Billed to the app developer. This request can use up to '+Math.min(remaining,reader?1:3)+' calls.' :
          'Insufficient allowance. Resets at midnight UTC. Practice is still available.')+
        '</p><div class="actions">'+(allowed?'<button class="confirm-ai">Confirm paid request</button>':'')+
        '<button class="secondary cancel-ai">Cancel</button></div>';
      display.querySelector('.cancel-ai').onclick=()=>display.replaceWith(button);
      const confirm=display.querySelector('.confirm-ai');
      if (confirm) confirm.onclick=()=>{ if (state===snapshot && !active) manage(action,{
        confirmed:true,revision:state.issue.revision,roundId:state.packet?.roundId
      }); };
    } catch { display.textContent='Allowance unavailable. Refresh to try again.'; }
    return;
  }
  if (action === 'publish') return manage('publish', {roundId:snapshot.fixture.roundId,revision:snapshot.fixture.revision,confirmed:true});
  if (action === 'history') return showHistory(call,document.getElementById('timeline'));
  if (action === 'use-rate') {
    const form = document.getElementById('calculator');
    form.closest('details').open=true;
    form.elements.rate.value=event.target.closest('button').dataset.rate;
    document.getElementById('estimate').textContent='Using the valid CSV rows. Adjust the percentage if the file is not representative.';
    form.elements.volume.focus();
    return;
  }
  if (action === 'label-check') return manage('start', { labelOnly: true, revision: snapshot.issue.revision });
  if (action === 'probe') {
    const state = snapshot;
    const target = document.getElementById('label-result');
    const button = event.target.closest('button');
    button.disabled = true;
    target.textContent = 'Checking with Jira…';
    try {
      const [empty, negative, inclusive] = await call('probeLabels', { roundId: state.packet.roundId });
      target.innerHTML = '<p><b>' + escape(state.issue.key) + (empty ? ' has no labels.' : ' has labels.') + '</b></p>' +
        [[state.filter.negative, negative], [state.filter.inclusive, inclusive]].map(([clause, match]) =>
          '<p><code>' + escape(clause) + '</code><br>→ ' + (match ? 'Included' : 'Excluded') + '</p>').join('');
    } catch (error) { target.textContent = error.message; }
    finally { button.disabled = false; }
    return;
  }
  if (action === 'boundaries') {
    const status=document.getElementById('boundary-status');
    const seen=[...snapshot.packet.cases.map(c=>c.values),...extras.map(c=>c.input)];
    const added=boundaryOrders(snapshot).filter(input=>!seen.some(v=>v.subtotal===input.subtotal && v.discount===input.discount));
    if (!added.length) status.textContent='All three are already in review.';
    else if (extras.length+added.length>5) status.textContent='Remove an extra example to make room. You can add up to five.';
    else {
      const first=extras.length;
      extras.push(...added.map(input=>({input,expected:''})));
      renderExtras();
      status.textContent='Added below. Choose an outcome for each new example.';
      document.querySelector('[data-extra="'+first+'"]').focus();
    }
    return;
  }
  if (action === 'include') {
    const form = document.getElementById('scenario');
    if (!form.reportValidity()) return;
    const status = document.getElementById('include-status');
    const input = checkScenario(snapshot, form);
    if (!input) { status.textContent = ''; return; }
    const seen = [...snapshot.packet.cases.map(c => c.values), ...extras.map(c => c.input)];
    if (seen.some(v => snapshot.packet.fields.every(f => v[f.id] === input[f.id]))) {
      status.textContent = 'These inputs are already in review.';
    } else if (extras.length >= 5) {
      status.textContent = 'You can add up to five examples.';
    } else {
      extras.push({ input, expected: '' });
      renderExtras();
      status.textContent = 'Added below. Choose its outcome before approving.';
      document.querySelector('#extras fieldset:last-child select').focus();
    }
    return;
  }
  if (action === 'remove') {
    extras.splice(Number(event.target.closest('button').dataset.index), 1);
    renderExtras();
    document.getElementById('include-status').textContent = 'Example removed.';
    return;
  }
  if (action === 'sample' || action === 'verify') {
    const button = event.target.closest('button');
    const impact = action === 'sample';
    const target = document.getElementById(impact ? 'sample-result' : 'verification');
    button.disabled = true;
    const state = snapshot;
    target.textContent = demo ? 'Checking…' : 'Checking on Forge…';
    try {
      const result = await call(impact ? 'sampleImpact' : 'compareRules', {
        practice: Boolean(state.practice), roundId: state.packet.roundId
      });
      if (snapshot !== state || !target.isConnected) return;
      if (impact) return showImpact(state.spec, null, result);
      const noneFit = !state.practice && result.length > 0 && result.every(r => r.passed < r.total);
      const splitFit = result.some(r => r.derived && r.passed === r.total) &&
        result.filter(r => !r.derived).every(r => r.passed < r.total);
      target.innerHTML = (noneFit ? '<p class="notice fail" role="status"><b>No proposed rule fits every approved example.</b> ' +
          'Use the approved examples as the source of truth. Check the exceptions below before implementing a general rule.</p>' : '') +
        (splitFit ? '<p class="notice"><b>The categories need different rules.</b> A split matches every approved example. Other inputs still need review.</p>' : '') +
        result.map(({ name, passed, total, results }, i) =>
        '<div class="check"><strong class="' + (passed === total ? 'pass' : 'fail') + '">' +
        (passed === total ? 'Pass' : 'Fail') + ' · ' + passed + '/' + total + '</strong> ' +
        (state.practice ? '' : '<b>' + String.fromCharCode(65 + i) + ' · </b>') + escape(name) +
        results.filter(r => !r.pass).map(r => '<div>' + (state.practice ?
          inputList(state.packet,state.fixture.cases.find(c=>c.id===r.id).input) : escape(r.id) + ' · ') + 'Expected ' +
          escape(outcomeLabel(state.packet, r.expected)) + ' · Got ' + escape(outcomeLabel(state.packet, r.actual)) + '</div>').join('') +
        '</div>').join('');
    } catch (error) { target.textContent = error.message; }
    finally { button.disabled = false; }
    return;
  }
  if ((action === 'rovo' || action === 'explain') && !demo && !snapshot.practice) {
    const explain = action === 'explain';
    const target = document.getElementById(explain ? 'scenario-status' : 'brief-status');
    const button=event.target.closest('button');
    button.disabled=true;
    let prompt;
    try {
      const { rovo } = await import('./forge.js');
      if (!await rovo.isEnabled()) throw new Error();
      if (explain) {
        if (!target.isConnected) return;
        target.textContent='Preparing your estimate…';
        const values=Object.fromEntries(new FormData(button.form));
        const {reference,issueKey}=await call('shareScenario',{roundId:snapshot.fixture.roundId,values});
        if (!target.isConnected) return;
        prompt='Explain monthly exposure for '+issueKey+' using scenario reference '+reference+
          '. Show the assumptions, approved examples and implementation evidence in a short Finance handoff.';
      }
      await rovo.open({ type: 'forge', agentKey: 'same-story-guide', agentName: 'Same Story Guide', ...(prompt ? {prompt} : {}) });
      target.textContent = prompt ? 'If the chat is blank, ask the guide to '+prompt : 'Ask the guide about ' + snapshot.issue.key + ' in Rovo Chat.';
    } catch {
      target.textContent = prompt || 'Rovo could not open here. Check access and refresh this decision before trying again.';
    } finally { button.disabled=false; }
    return;
  }
  if (action === 'brief') {
    const text = decisionBrief(snapshot.fixture, snapshot.report, snapshot.peer);
    const target = document.getElementById('brief-status');
    try {
      await navigator.clipboard.writeText(text);
      target.textContent = 'Decision brief copied.';
    } catch {
      target.innerHTML = '<textarea readonly aria-label="Decision brief" rows="6">' + escape(text) + '</textarea>';
      target.querySelector('textarea').select();
    }
    return;
  }
  if (action === 'download') return download(snapshot.fixture);
  if (action === 'copy-fixture') {
    const source = app.querySelector('textarea[aria-label="Approved fixture JSON"]');
    const status = document.getElementById('fixture-copy-status');
    try {
      await navigator.clipboard.writeText(source.value);
      status.textContent = 'Fixture copied.';
    } catch {
      source.focus();
      source.select();
      status.textContent = 'The JSON is selected. Use your browser’s copy command.';
    }
    return;
  }
  if (action === 'copy-mcp') {
    const target = document.getElementById('verification');
    const key = snapshot.issue.key;
    const message = snapshot.fixture ? 'Use get-approved-examples for ' + key + ' before implementation.' :
      'Call get-blind-cases for ' + key + '. Predict each outcome from the story alone and call submit-predictions. Wait for human approval before implementing.';
    try {
      await navigator.clipboard.writeText(message);
      target.textContent = 'Prompt copied.';
    } catch {
      target.textContent = message;
    }
    return;
  }
  return manage(action);
});

app.addEventListener('submit', event => {
  event.preventDefault();
  if (active) return;
  if (event.target.id === 'scenario') return checkScenario(snapshot, event.target);
  if (event.target.id === 'calculator') return calculate(event.target, !demo && !snapshot.practice);
  const data = new FormData(event.target);
  if (event.target.id==='live-report') return manage('liveReport',{roundId:snapshot.fixture.roundId,
    keys:data.get('keys').trim().split(/[\s,]+/).map(k=>k.toUpperCase())});
  if (event.target.id==='peer') return manage('peer',{roundId:snapshot.fixture.roundId,
    answers:snapshot.fixture.cases.map(c=>({caseId:c.id,outcome:data.get(c.id)}))});
  if (event.target.id === 'practice') return manage('practice', { threshold: Number(data.get('threshold')) });
  if (event.target.id === 'paste-report') return importReport(data.get('report'));
  if (event.target.id !== 'cases') return;
  const answers = snapshot.packet.cases.map(c => ({ caseId: c.id, outcome: data.get(c.id) }));
  const proposing=event.submitter?.value==='propose';
  const payload={
    confirmed:proposing,
    roundId: snapshot.packet.roundId, answers, note: data.get('note'),
    additional: extras.map(({ input }, i) => ({ input, expected: data.get('extra_' + i) }))
  };
  if (snapshot.answered && !proposing && !snapshot.practice && !demo) return reviewApproval(payload);
  return manage(snapshot.answered ? proposing?'propose':'approve' : 'answer',payload);
});

async function importReport(source) {
  try {
    if (typeof source !== 'string' || source.length > 30000) throw new Error('Choose a test report up to 30 KB.');
    const report = JSON.parse(source);
    await manage('importRun', { roundId: snapshot.packet.roundId, report });
  } catch (error) {
    errorMessage = error instanceof SyntaxError ? 'Provide a valid JSON test report.' : error.message;
    render();
  }
}

app.addEventListener('input', event => {
  if (event.target.form?.id === 'cases') clearApproval();
  if (event.target.form?.id === 'calculator') document.getElementById('estimate').textContent='';
});

app.addEventListener('change', async event => {
  if (event.target.id==='review-conflict') {
    app.querySelector('[data-action="confirm-approval"]').disabled=!event.target.checked;
  }
  if (event.target.hasAttribute('data-extra')) extras[Number(event.target.dataset.extra)].expected = event.target.value;
  if (event.target.id === 'impact-file' && event.target.files?.length) return showImpact(snapshot.spec, event.target.files[0]);
  if (event.target.id !== 'report' || active) return;
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 30000) throw new Error('The report is too large.');
    await importReport(await file.text());
  } catch (error) {
    errorMessage = error.message;
    render();
  }
});

async function boot() {
  if (!demo) {
    const {view,router}=await import('./forge.js');
    const context=await view.getContext();
    if (context.moduleKey==='same-story-decisions') {
      const {mountProject}=await import('./project.js');
      return mountProject(app,call,router);
    }
  }
  render();
  await manage('load');
}
boot().catch(()=>{app.textContent='Could not load Same Story. Refresh Jira to try again.';});

import { esc } from './workbench.js';

export function conflictCards(scan, currentIssue) {
  const side = policy => '<div class="policy-side"><b>' + esc(policy.kind) + ' · ' + esc(policy.issueKey) +
    '</b><p>' + esc(policy.question) + '</p><strong>' + esc(policy.outcome) + '</strong>' +
    (policy.issueKey === currentIssue ? '' :
      '<button type="button" class="secondary" data-open-issue="' + esc(policy.issueKey) +
      '">Open ' + esc(policy.issueKey) + '</button>') + '</div>';
  return (scan.total?'<section class="conflicts"><div class="eyebrow">Check before rollout</div><h2>'+
    scan.total+' potential policy conflict'+(scan.total===1?'':'s')+'</h2>'+
    '<p>Review the scope of both policies before changing either decision.</p>'+
    scan.conflicts.map(c=>'<article><b>'+esc(c.input)+'</b><div class="sides">'+side(c.left)+side(c.right)+'</div></article>').join('')+
    (scan.total>scan.conflicts.length?'<small>Showing the first 30 differences.</small>':'')+'</section>':
    '<p class="hint">'+(scan.shared?'No differences among comparable examples.':'No comparable examples yet.')+'</p>')+
    '<small>'+scan.shared+' matching input pairs across visible approvals and shared proposals. Matches require the same field labels, units, values and outcome choices. Different wording or uncovered cases may hide conflicts.</small>';
}

export function reviewBox(state, inputList, options, outcomeLabel) {
  if (!state.peer || state.practice) return '';
  const {fixture,peer,packet}=state;
  const result=peer.reviewedAt?'<p>'+esc(peer.name)+' · '+esc(new Date(peer.reviewedAt).toLocaleString())+'</p>'+
    '<p>'+ (fixture.cases.length - peer.differences.length) + ' of ' + fixture.cases.length + ' outcomes matched the approval.</p>'+
    peer.differences.map(d=>'<p>'+esc(d.caseId)+' · Reviewer chose '+esc(outcomeLabel(packet,d.outcome))+'</p>').join(''):
    state.isOwner ? '<p>Ask a teammate with access to open '+esc(fixture.issueKey)+' in Same Story? and review the examples. The owner cannot verify their own decision.</p>':
    '<form id="peer"><p>Select your expected behavior. Your name and any differences will be visible to readers of this issue. Only the first independent review is recorded for this approval.</p>'+
    fixture.cases.map(c=>'<fieldset class="case">'+inputList(packet,c.input)+'<label>Your outcome<select required name="'+esc(c.id)+'">'+options(packet,null,false)+'</select></label></fieldset>').join('')+
    '<button>Record second review</button></form>';
  return '<details id="second-review" class="tool" '+(!state.isOwner&&!peer.reviewedAt?'open':'')+'><summary>Second review · '+esc(peer.status)+'</summary>'+result+'</details>';
}

export function liveForm(state) {
  if (!state.filter || !state.isOwner || state.practice) return '';
  const hasLiveReport = state.report?.source === 'jira-jql';
  return '<details class="tool"><summary>'+ (hasLiveReport ? 'Rerun the live Jira test' : 'Run live Jira test') +
    '</summary><p>Test both label clauses on three Jira issues in this project. Provide one with no labels, one with '+esc(state.filter.label)+' and one with unrelated labels.</p>'+
    '<form id="live-report"><label>Three issue keys<input name="keys" required maxlength="200" placeholder="OPS-1, OPS-2, OPS-3" value="'+esc((state.controls||[]).join(', '))+'"></label>'+
    '<small>Replaces the latest report. Only you see the control keys. The test reads Jira issues and saves the result here.</small><button>Run and save report</button></form></details>';
}

export function testEvidence(state, outcomeLabel) {
  const {report:r,packet,fixture}=state;
  if (!r) return '';
  const live=r.source==='jira-jql';
  const outcome=id=>esc(outcomeLabel(packet,id));
  const actual=row=>'<span class="'+(row.pass?'pass':'fail')+'">'+(row.pass?'✓ ':'✗ ')+outcome(row.actual)+'</span>';
  return '<section class="test-report" id="implementation-report" aria-labelledby="report-title"><h3 id="report-title" tabindex="-1">'+
    (live?'Live JQL report':'Imported test report')+'</h3><p class="report-date">'+esc(new Date(r.executedAt||r.importedAt).toLocaleString())+'</p>'+
    (live?'<p>Jira ran both label clauses on three work items. The full project filter is outside this test.</p>':'')+
    '<div class="sides report-variants">'+
    (live?'<div class="policy-side"><b class="'+(r.baseline.passed===r.total?'pass':'fail')+'">Original clause · '+r.baseline.passed+'/'+r.total+' passed</b><code>'+esc(r.baseline.implementation)+'</code></div>':'')+
    '<div class="policy-side"><b class="'+(r.passed===r.total?'pass':'fail')+'">'+(live?'With empty-label check · ':'')+r.passed+'/'+r.total+' passed</b><code>'+esc(r.implementation)+'</code></div></div>'+
    '<details class="report-cases" '+(live?'open':'')+'><summary>Results by example</summary>'+
    r.results.map(row=>{
      const c=fixture.cases.find(c=>c.id===row.id);
      return '<article class="evidence-row"><b>'+esc(packet.fields.map(f=>f.label+' = '+c.input[f.id]+(f.unit?' '+f.unit:'')).join(', '))+'</b>'+
        '<div>Expected · '+outcome(row.expected)+'</div>'+
        (live?'<div>Original clause · '+actual(r.baseline.results.find(b=>b.id===row.id))+'</div>':'')+
        '<div>'+(live?'With empty-label check':'Actual')+' · '+actual(row)+'</div></article>';
    }).join('')+
    '</details>'+(live?'':'<small>Provided by the uploader. Execution was not independently verified.</small>')+'</section>';
}

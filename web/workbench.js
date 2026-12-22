import { compareRows } from './impact.js';
import { explore } from '../src/decision.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const label = (spec, id) => esc(spec.outcomes.find(o => o.id === id)?.label);
const reading = i => String.fromCharCode(65 + i);
const limits = f => f.type === 'enum' ? f.values.join(' / ') : f.min + ' to ' + f.max + ' ' + (f.unit || '');

function fieldControl(f, initial) {
  const name = 'name="' + esc(f.id) + '" required';
  const control = f.type === 'enum' ? '<select ' + name + '>' + f.values.map(v =>
    '<option value="' + esc(v) + '"' + (v === initial ? ' selected' : '') + '>' + esc(v) + '</option>').join('') +
    '</select>' : '<input type="number" step="1" ' + name + ' min="' + f.min + '" max="' + f.max +
      '" value="' + initial + '">';
  return '<label>' + esc(f.label) + (f.unit ? ' (' + esc(f.unit) + ')' : '') + control + '</label>';
}

function scenario(state, input) {
  const { spec, fixture } = state;
  const result = explore(spec, input, fixture);
  return '<p class="stamp">' + (result.approved ? 'Approved example · ' + label(spec, result.approved) :
    'Scenario only · No approval for this input') + '</p>' +
    result.readings.map(({ outcome, changes }, i) => '<div class="scenario"><span class="letter">' +
      reading(i) + '</span><div><b>' + label(spec, outcome) + '</b><p>' + esc(spec.readings[i].assumption) +
      '</p>' + changes.map(change => {
        const f = spec.fields.find(field => field.id === change.field);
        return '<div class="flip">Change only ' + esc(f.label) + ' to <b>' + esc(change.value) + ' ' +
          esc(f.unit) + '</b> → ' + label(spec, change.result) + '</div>';
      }).join('') + (!changes.length ? '<small>No single field changes the outcome in range.</small>' : '') +
      '</div></div>').join('');
}

// Practice uses whole dollars. Leave the outcome choices to the reviewer.
export function boundaryOrders(state) {
  if (!state.practice || state.fixture) return [];
  const threshold=state.threshold;
  if (!Number.isInteger(threshold)) return [];
  return [-1,0,1].map(offset=>({subtotal:threshold+10+offset,discount:10}));
}

export function orderTable(orders) {
  if (!orders?.length) return '';
  const outcome=id=>id==='free'?'Free':'Charge';
  return `<details><summary>Inspect all ${orders.length} sample orders</summary>
    <p>Preview only. Each column shows whether shipping is free or charged.</p>
    <div class="audit-table"><table><thead><tr><th>Cart</th><th>Coupon</th><th>Net</th><th>Before</th><th>After</th></tr></thead>
    <tbody>${orders.map(({subtotal,discount,before,after})=>
      `<tr><td>$${esc(subtotal)}</td><td>$${esc(discount)}</td><td>$${esc(subtotal-discount)}</td>
      <td>${outcome(before)}</td><td>${before===after?outcome(after):'<strong>→ '+outcome(after)+'</strong>'}</td></tr>`).join('')}</tbody>
    </table></div></details>`;
}

export function workbench(state) {
  const { spec, packet } = state;
  if (!spec) return '';
  const first = packet.cases[0].values;
  return '<section class="lab"><h3>What would change?</h3>' +
    (state.practice?'<p>The ten orders are a preview. The checkout test runs only the examples you approve.</p>':
      '<p>Only the examples you approve become expectations.</p>') +
    '<button type="button" class="secondary" data-action="sample">' +
    (state.practice ? 'Compare 10 sample orders' : 'Compare generated scenarios') + '</button>' +
    '<div id="sample-result" aria-live="polite"></div>' +
    (boundaryOrders(state).length ? '<div class="boundary"><b>Test the cutoff</b><p>Try $1 below, exactly at and $1 above the threshold after a $10 coupon. Choose each outcome yourself.</p>' +
      '<button class="secondary" type="button" data-action="boundaries">Add boundary examples</button><p id="boundary-status" role="status"></p></div>' : '') +
    '<details><summary>Try another scenario</summary><form id="scenario"><div class="grid">' +
    spec.fields.map(f => fieldControl(f, first[f.id])).join('') +
    '</div><button class="secondary">Check scenario</button></form>' +
    '<div id="scenario-result" aria-live="polite">' + scenario(state, first) + '</div>' +
    (!state.fixture ? '<button class="secondary" data-action="include" type="button">Add current inputs to review</button><p id="include-status" role="status"></p>' : '') +
    '<small>Each suggestion changes one field. Numbers use the nearest valid value that changes the outcome.</small></details>' +
    '<details><summary>Measure impact on a CSV</summary><p>Use anonymous rows, one per line. Your file stays in this tab. Up to 5,000 rows or 500 KB.</p>' +
    '<p>Required columns and allowed values</p><ul>' + spec.fields.map(f =>
      '<li><code>' + esc(f.id) + '</code> · ' + esc(f.label) + ' · ' + esc(limits(f)) + '</li>').join('') + '</ul>' +
    '<label>Choose CSV<input type="file" id="impact-file" accept=".csv,text/csv"></label>' +
    '<div id="impact-result" aria-live="polite"></div></details></section>';
}

export function checkScenario(state, form) {
  const data = new FormData(form);
  const target = document.getElementById('scenario-result');
  try {
    const input = Object.fromEntries(state.spec.fields.map(f =>
      [f.id, f.type === 'integer' ? Number(data.get(f.id)) : data.get(f.id)]));
    target.innerHTML = scenario(state, input);
    return input;
  } catch (error) { target.textContent = error.message; }
}

export async function showImpact(spec, file, sample) {
  const target = document.getElementById(file ? 'impact-result' : 'sample-result');
  try {
    if (file?.size > 500000) throw new Error('Choose a CSV up to 500 KB.');
    const { valid, skipped, different, counts } = file ? compareRows(spec, await file.text()) : sample;
    const summary = spec.readings.length > 1 ? different + ' of ' + valid + ' rows change outcome across readings' :
      valid + ' rows evaluated under one reading';
    target.innerHTML = (file ? '' : '<p>Illustrative scenarios · synthetic data</p>') +
      (valid ? '<h3>' + summary + '</h3>' + counts.map((group, i) =>
        '<div class="breakdown"><b>' + reading(i) + ' · ' + esc(spec.readings[i].assumption) + '</b>' +
        spec.outcomes.map(o => '<div class="bar"><span>' + esc(o.label) + '</span><progress value="' +
          group[o.id] + '" max="' + valid + '"></progress><strong>' + group[o.id] + '</strong></div>').join('') +
        '</div>').join('') : '<p>No valid rows.</p>') +
      (file ? '' : orderTable(sample.orders)) +
      (skipped.length ? '<p class="fail">Excluded ' + skipped.length + ' invalid rows. Check values and constraints on lines ' +
        skipped.slice(0, 8).join(', ') + (skipped.length > 8 ? '…' : '') + '.</p>' : '') +
      '<small>These counts describe the supplied rows only. They are not estimates of revenue or customer volume.</small>' +
      (file && valid && spec.readings.length>1 && document.getElementById('calculator') ?
        '<button type="button" class="secondary" data-action="use-rate" data-rate="'+(100*different/valid).toFixed(2)+'">Use '+
          (100*different/valid).toFixed(2)+'% in impact estimate</button>' : '');
  } catch (error) { target.textContent = error.message; }
}

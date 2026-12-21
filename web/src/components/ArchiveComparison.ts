import { parseComparison, parseEditions, type Comparison, type Edition } from '../data-context.js';
import { staticPreview } from '../state/store';
import { el, node } from '../ui/dom';
import { num, t } from '../ui/labels';
import type { Term } from '../i18n';

const labels = {listed_sites:'listed', scheduled_sites:'scheduled', iata_coded_sites:'iata', scheduled_share_pct:'share'} as const;
let list: Edition[] = [];
let phase: 'idle'|'loading'|'ready'|'disabled'|'error' = 'idle';
let warning: Term | undefined;
let result: Comparison | undefined;
let from = '', to = '', code = 'CA';
let requestId = 0;
let pending = false;
let signal: AbortController | undefined;

async function read(url: string, abort?: AbortSignal): Promise<unknown> {
  const deadline = AbortSignal.timeout(8000);
  const response = await fetch(url, {signal: abort ? AbortSignal.any([abort,deadline]) : deadline, cache:'no-store'});
  if (!response.ok) throw new Error('archive_unavailable');
  return response.json();
}
function stopComparison() {
  ++requestId; signal?.abort(); pending = false; result = undefined; warning = undefined;
}
async function load() {
  if (staticPreview || phase === 'loading') return;
  stopComparison();
  phase = 'loading'; renderArchive();
  try {
    const value = parseEditions(await read('/api/archive?limit=15'));
    list = value.editions;
    from = list[1]?.snapshot_id ?? '';
    to = list[0]?.snapshot_id ?? '';
    phase = value.enabled ? 'ready' : 'disabled';
  } catch { phase = 'error'; }
  renderArchive();
}
async function run() {
  if (staticPreview || pending) return;
  stopComparison();
  const a = list.find(item=>item.snapshot_id===from), b = list.find(item=>item.snapshot_id===to);
  if (!a || !b || from===to || Date.parse(a.acquired_at)>=Date.parse(b.acquired_at)) {
    warning = 'archiveOrder'; renderStatus(); return;
  }
  const id = requestId, selected = {before:from,after:to,country:code};
  pending = true; signal = new AbortController(); renderStatus();
  const query = new URLSearchParams({...selected, domain:'coverage'});
  try {
    const x = await read('/api/archive/diff?' + query, signal.signal);
    if (id===requestId) result = parseComparison(x, selected.before, selected.after, selected.country);
  } catch { if (id===requestId) warning = 'archiveUnavailable'; }
  finally { if (id===requestId) { pending=false; renderStatus(); } }
}
function tableText(x: number|null, unit='', signed=false) {
  return x===null ? '—' : (signed&&x>0?'+':'') + num(x,2) + unit;
}
function dump(value: Comparison, kind: 'json'|'md') {
  const header = `# ${t('compareEditions')}\n\n${t('compareEditionsNote')}\n\n`;
  const meta = [value.before,value.after].map(e=> `- ${e.acquired_at} · \`${e.sha256}\` · ${e.source_url}`).join('\n');
  const table = ['| Country | Metric | Before | After | Change | Relative |','| --- | --- | ---: | ---: | ---: | ---: |',
    ...value.diffs.map(r=>`| ${r.country} | ${r.metric} | ${r.before??'—'} | ${r.after??'—'} | ${r.delta??'—'} | ${r.delta_pct===null ? r.relative_status : r.delta_pct+'%'} |`)].join('\n');
  const body = kind === 'json' ? JSON.stringify(value,null,2) : header+'Scope: country coverage (scheduled-share absolute changes are percentage points).\n\n'+meta+'\n\n'+table;
  const url = URL.createObjectURL(new Blob([body+'\n'],{type:kind==='json'?'application/json':'text/markdown;charset=utf-8'}));
  const a = node('a'); a.href = url; a.download = 'icerx-archived-coverage.' + kind; a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function renderStatus() {
  const status = el('archive-status'), results = el('archive-results');
  const msg = staticPreview ? 'archiveStatic' : phase==='loading'||pending ? 'archiveLoading'
    : phase==='disabled' ? 'archiveDisabled' : phase==='error' ? 'archiveUnavailable'
    : list.length<2 ? 'archiveFew' : warning;
  status.textContent = msg ? t(msg) : '';
  results.replaceChildren();
  const submit = document.querySelector<HTMLButtonElement>('#archive-compare');
  if (submit) submit.disabled = pending;
  if (!result) return;
  const value = result;
  for (const e of [value.before,value.after]) {
    results.append(node('p', e.acquired_at, 'fine'), node('code', e.sha256, 'checksum'));
  }
  const wrap=node('div',undefined,'table-scroll'), table=node('table');
  table.append(node('caption',t('compareEditions')+' · '+value.diffs[0].country,'visually-hidden'));
  const head=table.createTHead().insertRow();
  for (const key of ['archiveMetric','archiveBefore','archiveAfter','archiveDelta','archiveRelative'] as const) {
    const h=node('th',t(key)); h.scope='col'; head.append(h);
  }
  const body=table.createTBody();
  for (const r of value.diffs) {
    const row=body.insertRow(), name=node('th',t(labels[r.metric])); name.scope='row'; row.append(name);
    const isShare=r.metric==='scheduled_share_pct';
    row.insertCell().textContent=tableText(r.before,isShare?'%':'');
    row.insertCell().textContent=tableText(r.after,isShare?'%':'');
    const delta=row.insertCell(); delta.dataset.change=r.direction;
    delta.textContent=tableText(r.delta,isShare?' pp':'',true);
    row.insertCell().textContent=r.relative_status==='zero_baseline'?t('archiveZero')
      :r.relative_status==='missing'?t('archiveMissing'):tableText(r.delta_pct,'%',true);
  }
  wrap.append(table); results.append(wrap);
  const exports=node('div',undefined,'actions');
  for (const kind of ['md','json'] as const) {
    const b=node('button',t(kind==='md'?'markdown':'json')); b.type='button';
    b.addEventListener('click',()=>dump(value,kind)); exports.append(b);
  }
  results.append(exports);
}
export function renderArchive() {
  const content=el('archive-content'); content.replaceChildren();
  if (phase==='idle' && !staticPreview) return;
  const status=node('p',undefined,'fine'); status.id='archive-status'; status.role='status'; status.tabIndex=-1;
  const results=node('div'); results.id='archive-results';
  content.append(node('p',t('compareEditionsNote'),'fine'), status);
  if (phase==='ready' && list.length>=2) {
    const form=node('form',undefined,'archive-form');
    for (const [id, val, title] of [['archive-before',from,'archiveBefore'],['archive-after',to,'archiveAfter']] as const) {
      const label=node('label',t(title)); label.htmlFor=id;
      const field=node('select'); field.id=id;
      for (const e of list) {
        const opt=node('option',e.acquired_at.slice(0,19)+' · '+e.sha256.slice(0,8)); opt.value=e.snapshot_id; field.append(opt);
      }
      field.value=val;
      field.addEventListener('change',()=>{if(id==='archive-before')from=field.value;else to=field.value;stopComparison();renderStatus();});
      form.append(label,field);
    }
    const cl=node('label',t('country')); cl.htmlFor='archive-country';
    const input=node('input'); input.id='archive-country';input.maxLength=2;input.size=4;input.required=true;input.pattern='[A-Za-z]{2}';input.value=code;
    input.addEventListener('input',()=>{code=input.value.toUpperCase();stopComparison();renderStatus();});
    const submit=node('button',t('archiveCompare'));submit.type='submit';submit.id='archive-compare';
    form.append(cl,input,submit);
    form.addEventListener('submit',e=>{e.preventDefault();void run();});content.append(form);
  }
  if(!staticPreview&&phase!=='loading'){
    const button=node('button',t('archiveReload'),'quiet small'); button.type='button';
    button.addEventListener('click',()=>{void load();}); content.append(button);
  }
  content.append(results);renderStatus();
}
export function bindArchive() {
  if(staticPreview){renderArchive();return;}
  const panel=el<HTMLDetailsElement>('archive-panel');
  panel.addEventListener('toggle',()=>{if(panel.open && phase==='idle')void load();});
}

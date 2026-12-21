import { bundle } from '../api/client';
import { parseEconomics } from '../contracts';
import type { Economics } from '../contracts';
import { s } from '../state/store';
import { el, node } from '../ui/dom';
import { t } from '../ui/labels';
import { chartColors, chartExportBar } from './ChartExportBar';

let data: Economics | undefined;
let pending: Promise<void> | undefined;
let failure = false;
let selectedId = 'fuel';
let dispose: (()=>void) | undefined;
let epoch = 0;
const onScreen = () => s.view === 'chain' && s.chainView === 'scenario';

function denomination(n: number) {
  return new Intl.NumberFormat(s.language,{style:'currency',currency:data?.currency||'USD',minimumFractionDigits:2}).format(n);
}
function label(id:string) {
  const n=data?.nodes.find(item=>item.id===id);
  return n ? (s.language==='en' ? n.label_en : n.label_zh) : id;
}
function selected(id:string, focus=false) {
  selectedId=id;
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-economics]')) {
    b.setAttribute('aria-pressed',String(b.dataset.economics===id));
  }
  renderScenarioInspector();
  if(focus) el('scenario-source').focus();
}
function renderScenarioInspector() {
  const parent=el('graph-sources');
  parent.replaceChildren();
  if (!data || !onScreen()) return;
  const p=node('section',undefined,'provenance-card');
  p.id='scenario-source';p.tabIndex=-1;
  const row=data.allocation.find(a=>a.id===selectedId);
  p.append(node('p',t('scenarioLabel'),'mini-kicker'),node('h3',t('scenarioEvidence')),
    node('p',label(selectedId),'scenario-source-label'));
  if (row) p.append(node('p',t('baseline')+': '+denomination(row.baseline_value)+' · '+t('stressed')+': '+denomination(row.stressed_value),'fine'));
  else p.append(node('p',denomination(data.unit_revenue),'fine'));
  p.append(node('p',t('classification')+': '+data.provenance.source_mode,'fine'),node('p',data.provenance.methodology,'fine'));
  const caveats=node('ul',undefined,'source-list');
  data.provenance.limitations.forEach(l=>caveats.append(node('li',l,'fine')));
  p.append(caveats);
  parent.append(p);
}
export function stopScenario() { epoch++; dispose?.(); dispose=undefined; }

export function renderScenario() {
  stopScenario();
  if (!onScreen()) return;
  const host=el('scenario-panel');
  host.replaceChildren(node('h3',t('scenarioTab')),node('p',t('scenarioNote'),'scenario-notice'));
  if (!data) {
    renderScenarioInspector();
    host.append(node('p',t(failure?'scenarioMissing':'scenarioLoading'),'fine'));
    if(!pending && !failure) pending=bundle('economics').then(parseEconomics).then(d=>{data=d;})
      .catch(()=>{failure=true;}).finally(()=>{if(onScreen())renderScenario();});
    return;
  }
  const chart=node('div',undefined,'scenario-chart');
  chart.hidden=true;chart.setAttribute('aria-hidden','true');
  const exports=chartExportBar('scenario',()=>{
    const plot=chart.querySelector('svg');
    if(!plot||!chart.isConnected||!onScreen())return;
    return {plot,title:t('scenarioTab'),disclosure:t('scenarioNote'),...chartColors(chart)};
  });
  host.append(exports.element,chart);
  const shock=data.sensitivity.fuel_shock_bp/100;
  host.append(node('p',t('shock')+': '+(shock>0?'+':'')+shock+'% · '+t('residual')+' '+denomination(data.sensitivity.baseline_margin)+
    ' → '+denomination(data.sensitivity.stressed_margin),'scenario-note'));
  const scroller=node('div',undefined,'table-scroll');
  const table=node('table',undefined,'scenario-table');
  table.append(node('caption',t('scenarioTable'),'visually-hidden'));
  const headings=node('thead');
  const header=node('tr');
  [t('scenarioTab'),t('baseline'),t('stressed')].forEach(txt=>{const th=node('th',txt);th.scope='col';header.append(th);});
  headings.append(header);table.append(headings);
  const body=node('tbody');
  data.allocation.forEach(a=>{
    const tr=node('tr');
    const th=node('th'); th.scope='row';
    const b=node('button',label(a.id),'quiet');b.type='button';b.dataset.economics=a.id;
    b.setAttribute('aria-pressed',String(a.id===selectedId));
    b.addEventListener('click',()=>selected(a.id));th.append(b);
    tr.append(th,node('td',denomination(a.baseline_value)),node('td',denomination(a.stressed_value)));
    body.append(tr);
  });
  table.append(body);scroller.append(table);host.append(scroller);
  const evidence=node('button',t('inspectSource'),'quiet'); evidence.type='button';
  evidence.addEventListener('click',()=>selected(selectedId,true));
  host.append(evidence);
  renderScenarioInspector();
  const id=epoch;
  void import('../charts/allocation').then(m=>{
    if(epoch!==id||!onScreen()||!chart.isConnected||!data)return;
    chart.hidden=false;
    dispose=m.mountAllocation(chart,data,label,denomination,share=>new Intl.NumberFormat(s.language,{style:'percent',maximumFractionDigits:2}).format(share),id=>selected(id,true));
    exports.update();
  }).catch(()=>{chart.hidden=true;});
}

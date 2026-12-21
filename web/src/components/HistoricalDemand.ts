import { bundle } from '../api/client';
import { parseDemand, type Demand } from '../data-context.js';
import { el, link, node } from '../ui/dom';
import { num, t } from '../ui/labels';

let phase: 'idle'|'loading'|'ready'|'error'='idle';
let demand: Demand|undefined;
export function renderDemand() {
  const root=el('bts-content');root.replaceChildren();
  if(phase==='idle')return;
  root.append(node('p',t('btsScope'),'fine'));
  if(!demand) {
    const status=node('p',t(phase==='loading'?'btsLoading':'btsUnavailable'),'fine');status.role='status';root.append(status);return;
  }
  root.append(link(demand.source.url,'Bureau of Transportation Statistics ↗'),
    node('p',t('acquired')+': '+demand.source.retrieved_at,'fine'),node('code',demand.source.sha256,'checksum'));
  const wrap=node('div',undefined,'table-scroll'),table=node('table');
  table.append(node('caption',t('btsDemand'),'visually-hidden'));
  const head=table.createTHead().insertRow();
  for(const key of ['month','btsTotal','btsDomestic','btsInternational'] as const){
    const h=node('th',t(key));h.scope='col';head.append(h);
  }
  const body=table.createTBody();
  for(const point of [...demand.rows].reverse()){
    const row=body.insertRow();
    for(const text of [point.month,num(point.total),num(point.domestic),num(point.international)])row.insertCell().textContent=text;
  }
  wrap.append(table);root.append(wrap);
}
export function bindDemand() {
  const panel=el<HTMLDetailsElement>('bts-panel');
  panel.addEventListener('toggle',()=>{
    if(!panel.open||phase!=='idle')return;
    phase='loading';renderDemand();
    void bundle('bts-demand').then(parseDemand).then(value=>{demand=value;phase='ready';})
      .catch(()=>{phase='error';}).finally(renderDemand);
  });
}

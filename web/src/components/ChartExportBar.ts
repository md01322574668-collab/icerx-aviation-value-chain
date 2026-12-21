import type { ExportFigure } from '../charts/export';
import { node } from '../ui/dom';
import { t } from '../ui/labels';

type ChartName='relationship'|'scenario';
export function chartColors(element: HTMLElement) {
  const css=getComputedStyle(element);
  return {
    background:css.getPropertyValue('--well').trim(),
    panel:css.getPropertyValue('--panel-alt').trim(),
    foreground:css.getPropertyValue('--text').trim(),
    muted:css.getPropertyValue('--weak').trim(),
    accent:css.getPropertyValue('--accent-strong').trim(),
  };
}
export function chartExportBar(name:ChartName,getFigure:()=>ExportFigure|undefined){
  const outer=node('div',undefined,'chart-export');
  const buttons=node('div',undefined,'actions');
  buttons.setAttribute('role','group');buttons.setAttribute('aria-label',t('chartExport'));
  const status=node('p',undefined,'fine');status.setAttribute('role','status');status.id=name+'-export-status';
  const ready:HTMLButtonElement[]=[];
  for(const format of ['svg','png'] as const){
    const b=node('button',t(format==='svg'?'chartSvg':'chartPng'));
    b.type='button';b.id=name+'-'+format;
    b.disabled=!getFigure();
    b.addEventListener('click',async()=>{
      status.textContent='';
      const spec=getFigure();
      if(!spec){status.textContent=t('chartNotReady');return;}
      b.disabled=true;
      try {
        const {exportFigure}=await import('../charts/export');
        await exportFigure(spec,format,'icerx-aviation-'+name);
        status.textContent=t('chartSaved');
      } catch { status.textContent=t(format==='png'?'chartRasterError':'chartNotReady'); }
      finally{b.disabled=!getFigure();}
    });
    ready.push(b);buttons.append(b);
  }
  outer.append(buttons,status);
  return {element:outer,update(){
    const available=Boolean(getFigure());
    for(const b of ready)b.disabled=!available;
  }};
}

import { markdownReport } from '../contracts';
import { s } from '../state/store';
import { el, node } from '../ui/dom';
import { t } from '../ui/labels';
import { downloadText } from '../ui/download';

function draftArea() { return el<HTMLTextAreaElement>('copy-markdown-fallback'); }
export function resetCopyFeedback() {
  const note=document.getElementById('copy-markdown-status');
  if(note)note.textContent='';
  const area=document.getElementById('copy-markdown-fallback') as HTMLTextAreaElement|null;
  if(area){area.hidden=true;area.value='';}
}
export function renderCopyBar() {
  const button=document.getElementById('copy-markdown');
  if(button)button.textContent=t('copyMarkdown');
  const fallback=document.getElementById('copy-markdown-fallback');
  if(fallback)fallback.setAttribute('aria-label',t('copyManual'));
}
export function bindExports() {
  const markdown=el<HTMLButtonElement>('export-markdown');
  const copy=node('button',t('copyMarkdown'));
  copy.id='copy-markdown';copy.type='button';markdown.after(copy);
  const bar=markdown.parentElement!;
  const status=node('p',undefined,'fine');status.id='copy-markdown-status';status.setAttribute('role','status');
  const area=node('textarea');area.id='copy-markdown-fallback';area.readOnly=true;area.hidden=true;area.rows=4;
  bar.after(status,area);renderCopyBar();

  copy.addEventListener('click',async()=>{
    const report=s.optional[s.mode];
    if(!report)return;
    resetCopyFeedback();
    const markdown=markdownReport(report);
    try {
      if(!navigator.clipboard?.writeText)throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(markdown);
      if(s.optional[s.mode]===report)status.textContent=t('copyDone');
    } catch {
      if(s.optional[s.mode]!==report)return;
      // Clipboard denied/insecure context: offer ordinary selection rather than claiming success.
      const fallback=draftArea();fallback.value=markdown;fallback.hidden=false;fallback.focus();fallback.select();
      status.textContent=t('copyManual');
    }
  });
  markdown.addEventListener('click',()=>{
    const report=s.optional[s.mode];
    if(report)downloadText('icerx-aviation-'+report.mode+'.md',markdownReport(report),'text/markdown;charset=utf-8');
  });
  el('export-json').addEventListener('click',()=>{
    const report=s.optional[s.mode];
    if(report)downloadText('icerx-aviation-'+report.mode+'.json',JSON.stringify({schema_version:'1',...report},undefined,2)+'\n','application/json');
  });
  el('print').addEventListener('click',()=>{if(s.optional[s.mode])window.print();});
}

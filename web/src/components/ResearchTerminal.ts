import { ResearchFailure, runResearch } from '../api/research-session';
import { s } from '../state/store';
import type { Mode, Replay } from '../state/store';
import { el } from '../ui/dom';
import { t } from '../ui/labels';
import { renderEvidence } from './ProvenanceDrawer';
import { createReplay } from './ResearchReplay';
import { bindExports, renderCopyBar, resetCopyFeedback } from './ResearchExportBar';
import { displayError, renderDraft, renderProgress, renderMode as drawMode, renderReport as drawReport } from './ResearchStreamRenderer';

const question=el<HTMLTextAreaElement>('question');
const form=el<HTMLFormElement>('research');

export function renderMode() { drawMode(); renderCopyBar(); }
export function renderReport() { resetCopyFeedback(); drawReport(); }

function clearLive() {
  s.active?.abort();
  s.active=undefined;
  s.partialAgentText='';
  s.partialEvidence=[];
}
function setMode(mode: Mode) {
  if(s.mode!==mode){
    clearLive();
    s.statusText=undefined;
    s.errorText=undefined;
    s.progress=[];
  }
  s.mode=mode; renderMode(); renderReport();
}
async function submit() {
  const value=question.value.trim();
  if(!value||s.mode!=='agent'||s.active||s.configured===false)return;
  s.optional.agent=undefined; s.statusText='noStages'; s.errorText=undefined; s.progress=[];
  s.partialAgentText=''; s.partialEvidence=[];
  const controller=new AbortController();
  s.active=controller;
  const current=()=>s.active===controller;
  let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},90_000);
  renderMode();renderReport();
  try {
    const report=await runResearch(value,controller.signal,{
      stage(key) {
        if(!current()||s.progress[s.progress.length-1]===key)return;
        s.progress.push(key);s.statusText=key;renderProgress();
      },
      evidence(rows){if(current()){s.partialEvidence=rows;renderEvidence();}},
      draft(text){if(current()){s.partialAgentText=text;renderDraft();}},
    });
    if(!current())return;
    s.optional.agent=report;
    s.statusText='completed';
    renderReport();
  } catch(error){
    if(!current())return;
    s.statusText=undefined;
    if(timedOut)displayError('timeout');
    else if(controller.signal.aborted)s.statusText='cancelled';
    else displayError(error instanceof ResearchFailure?error.term:'resultError');
  } finally {
    clearTimeout(timer);
    if(current()){clearLive();renderMode();renderEvidence();}
  }
}

export function bindResearch() {
  bindExports();
  form.addEventListener('submit',event=>{event.preventDefault();void submit();});
  for(const b of document.querySelectorAll<HTMLButtonElement>('button[data-replay]')){
    b.addEventListener('click',()=>{
      s.replayPreset=b.dataset.replay as Replay;s.optional.replay=createReplay(s.replayPreset);
      s.errorText=s.optional.replay?undefined:'emptySelection';s.statusText=s.optional.replay?'completed':undefined;
      renderProgress();renderReport();
    });
  }
  el('mode-replay').addEventListener('click',()=>setMode('replay'));
  el('mode-agent').addEventListener('click',()=>setMode('agent'));
  el('cancel').addEventListener('click',()=>{
    clearLive();s.statusText='cancelled';s.errorText=undefined;renderMode();renderEvidence();question.focus();
  });
  el('sample').addEventListener('click',()=>{question.value=t('exampleQuestion');question.focus();});
}

export function refreshReplay() {
  if(!s.replayPreset)return;
  s.optional.replay=createReplay(s.replayPreset);
  if(s.mode==='replay')renderReport();
}

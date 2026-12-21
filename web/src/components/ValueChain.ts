import { s } from '../state/store';
import { el, node, revealed } from '../ui/dom';
import { graphName, t } from '../ui/labels';
import { chartColors, chartExportBar } from './ChartExportBar';
import { renderGraphSources } from './ProvenanceDrawer';
import { renderScenario, stopScenario } from './ScenarioView';

const positions = [[14,20],[14,52],[49,52],[47,20],[14,84],[83,20],[83,70]];
const NS='http://www.w3.org/2000/svg';
let generation=0;
let dispose:(()=>void)|undefined;
function coordinate(index:number) { return positions[index] ?? [50,50]; }

function controls() {
  if (!document.getElementById('chain-controls')) {
    const group=node('div',undefined,'research-choice');
    group.id='chain-controls';group.setAttribute('role','group');
    for(const name of ['relationship','scenario'] as const){
      const b=node('button'); b.id='chain-mode-'+name;b.type='button';
      b.addEventListener('click',()=>{s.chainView=name;renderGraph();});group.append(b);
    }
    const scenario=node('section',undefined,'chain-scenario');
    scenario.id='scenario-panel';scenario.hidden=true;
    el('chain-state').before(group);el('chain-list').after(scenario);
  }
  el('chain-controls').setAttribute('aria-label',t('chain'));
  el('chain-mode-relationship').textContent=t('relationshipTab');
  el('chain-mode-scenario').textContent=t('scenarioTab');
  for (const name of ['relationship','scenario'] as const) {
    el('chain-mode-'+name).setAttribute('aria-pressed',String(s.chainView===name));
  }
}
function closeChart(){ generation++;dispose?.();dispose=undefined; }
export function renderGraph() {
  closeChart(); stopScenario();
  if(s.view!=='chain')return;
  controls();
  const relationship=s.chainView==='relationship';
  const status=el('chain-state');
  status.hidden=!relationship||Boolean(s.graph);
  status.textContent=t(s.graphError?'chainError':'loadingChain');
  for(const id of ['graph-wrap','chain-detail','chain-list']) revealed(id,relationship&&Boolean(s.graph));
  revealed('scenario-panel',!relationship);
  if(!relationship){renderScenario();return;}
  if(!s.graph){renderGraphSources();return;}
  const graph=s.graph;
  if(!graph.nodes.some(n=>n.id===s.selectedNode))s.selectedNode=graph.nodes[0].id;
  const container=el('graph');
  container.replaceChildren();
  // Always provide a dependency-independent visual and the same native stage buttons.
  const fallback=document.createElementNS(NS,'svg');
  fallback.classList.add('graph-fallback');
  fallback.setAttribute('viewBox','0 0 600 340'); fallback.setAttribute('aria-hidden','true');
  fallback.setAttribute('preserveAspectRatio','none');
  for(const edge of graph.edges){
    const a=graph.nodes.findIndex(n=>n.id===edge.source);
    const b=graph.nodes.findIndex(n=>n.id===edge.target);
    const [x1,y1]=coordinate(a),[x2,y2]=coordinate(b);
    const line=document.createElementNS(NS,'line');
    line.setAttribute('x1',String(x1*6));line.setAttribute('y1',String(y1*3.4));
    line.setAttribute('x2',String(x2*6));line.setAttribute('y2',String(y2*3.4));
    if(s.selectedEdge ? s.selectedEdge.source===edge.source&&s.selectedEdge.target===edge.target : edge.source===s.selectedNode||edge.target===s.selectedNode)line.classList.add('linked');
    fallback.append(line);
  }
  container.append(fallback);
  const canvas=node('div',undefined,'graph-chart');canvas.setAttribute('aria-hidden','true');
  canvas.hidden=true;container.append(canvas);
  graph.nodes.forEach((item,index)=>{
    const b=node('button',undefined,'graph-node');b.id='graph-node-'+item.id;b.type='button';
    b.setAttribute('aria-pressed',String(!s.selectedEdge&&item.id===s.selectedNode));
    b.style.left=coordinate(index)[0]+'%';b.style.top=coordinate(index)[1]+'%';
    b.append(node('span','0'+(index+1),'node-index'),node('strong',graphName(item.id)));
    b.addEventListener('click',()=>{
      s.selectedNode=item.id;s.selectedEdge=undefined;renderGraph();document.getElementById(b.id)?.focus();
    });
    container.append(b);
  });
  const chosen=graph.nodes.find(n=>n.id===s.selectedNode)!;
  const detail=el('chain-detail');
  const exports=chartExportBar('relationship',()=>{
    if(!container.isConnected||s.chainView!=='relationship'||s.view!=='chain')return;
    const plot=canvas.querySelector('svg')??fallback;
    return {plot,title:t('chain'),disclosure:t('chainCaveat'),...chartColors(container),
      overlays:graph.nodes.map((n,i)=>({x:coordinate(i)[0],y:coordinate(i)[1],label:graphName(n.id),selected:!s.selectedEdge&&n.id===s.selectedNode}))};
  });
  const relationshipName=(e:typeof graph.edges[number])=>graphName(e.source)+' → '+graphName(e.target);
  const edge=s.selectedEdge;
  detail.replaceChildren(node('p',t(edge?'selectedRelationship':'selectedStage'),'mini-kicker'),
    node('h3',edge?relationshipName(edge):graphName(chosen.id)),node('p',edge?edge.relationship+' · '+edge.description:chosen.description));
  if(!edge&&chosen.examples.length) detail.append(node('p',t('examples')+': '+chosen.examples.join(' · '),'fine'));
  if(!edge&&chosen.metric_labels.length) detail.append(node('p',t('metricsCandidate')+': '+chosen.metric_labels.join(' · '),'fine'));
  const evidence=node('button',t('inspectSource'),'quiet');evidence.type='button';
  evidence.addEventListener('click',()=>el('chain-provenance-card').focus());detail.append(evidence,exports.element);
  const edges=el('edge-list');
  edges.replaceChildren();
  graph.edges.forEach(rel=>{
    const li=node('li');const choose=node('button',relationshipName(rel),'quiet'); choose.type='button';
    choose.addEventListener('click',()=>{s.selectedEdge=rel;renderGraph();el('chain-provenance-card').focus();});
    li.append(choose,node('p',rel.relationship+' · '+rel.description));edges.append(li);
  });
  renderGraphSources();
  const ticket=generation;
  void import('../charts/relationship').then(m=>{
    if(generation!==ticket||!canvas.isConnected||s.view!=='chain'||s.chainView!=='relationship')return;
    canvas.hidden=false;
    dispose=m.mountRelationship(canvas,graph,positions,s.selectedNode,s.selectedEdge,graphName,link=>{
      s.selectedEdge=link;renderGraph();el('chain-provenance-card').focus();
    });
    fallback.style.display='none';
  }).catch(()=>{canvas.hidden=true;});
}

import { init, use } from 'echarts/core';
import type { EChartsCoreOption } from 'echarts/core';
import { GraphChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { Graph } from '../contracts';

use([GraphChart, TooltipComponent, SVGRenderer]);
type Edge = Graph['edges'][number];

export function mountRelationship(
  host: HTMLElement, graph: Graph, positions: number[][], selected: string, selectedEdge: Edge | undefined,
  label: (id:string)=>string, onEdge:(edge:Edge)=>void,
) {
  const chart = init(host, undefined, {renderer:'svg'});
  const css = getComputedStyle(host);
  const highlight = css.getPropertyValue('--accent-strong').trim();
  const weak = css.getPropertyValue('--weak').trim();
  const active=(e:Edge)=>selectedEdge ? (selectedEdge.source===e.source&&selectedEdge.target===e.target) : (e.source===selected||e.target===selected);
  const opts:EChartsCoreOption = {
    animation:false,
    tooltip:{renderMode:'richText',confine:true,formatter:(p:{data?:{ref?:Edge}}) => {
      const e=p.data?.ref;
      return e ? label(e.source) + ' → ' + label(e.target) + '\n' + e.relationship : '';
    }},
    series:[{
      type:'graph', layout:'none', left:'14%', right:'17%', top:'20%', bottom:'16%',
      roam:false, draggable:false, symbolSize:7, label:{show:false},
      itemStyle:{color:highlight},
      emphasis:{disabled:true},
      data:graph.nodes.map((n,i)=>({name:n.id,x:positions[i][0],y:positions[i][1]})),
      links:graph.edges.map(e=>({source:e.source,target:e.target,ref:e,
        lineStyle:{color:active(e) ? highlight : weak,width:1.8,
          opacity:active(e) ? 1 : .52,curveness:.12}})),
      lineStyle:{width:1.8},
    }],
  };
  chart.setOption(opts);
  chart.on('click', p => {
    if (p.dataType !== 'edge' || !p.data || typeof p.data !== 'object') return;
    const candidate = p.data as unknown as {source?:unknown;target?:unknown};
    const source = graph.edges.find(e=>e.source===candidate.source && e.target===candidate.target);
    if (source) onEdge(source);
  });
  const resize = new ResizeObserver(() => chart.resize());
  resize.observe(host);
  return () => { resize.disconnect(); chart.dispose(); };
}

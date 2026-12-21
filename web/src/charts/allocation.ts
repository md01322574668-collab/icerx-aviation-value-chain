import { init, use } from 'echarts/core';
import type { EChartsCoreOption } from 'echarts/core';
import { SankeyChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { Economics } from '../contracts';

use([SankeyChart, TooltipComponent, SVGRenderer]);
export function mountAllocation(host:HTMLElement, data: Economics,
  label:(id:string)=>string, value:(n:number)=>string, share:(fraction:number)=>string, onPick:(id:string)=>void
) {
  const chart = init(host, undefined, {renderer:'svg'});
  const props=getComputedStyle(host);
  const text=props.getPropertyValue('--text').trim();
  const accent=props.getPropertyValue('--accent-strong').trim();
  const opts:EChartsCoreOption={
    animation:false,
    tooltip:{renderMode:'richText',confine:true,formatter:(p:{data?:{target?:string,value?:number,name?:string}}) => {
      const d=p.data;
      return d?.target && typeof d.value==='number' ? label(d.target) + ': ' + value(d.value) + ' (' + share(d.value/data.unit_revenue) + ')' : d?.name ? label(d.name) : '';
    }},
    series:[{
      type:'sankey',left:15,right:125,top:10,bottom:10,nodeWidth:14,nodeGap:10,draggable:false,
      nodeAlign:'justify', emphasis:{focus:'adjacency'},label:{color:text,overflow:'truncate',width:115,formatter:(p:{name:string})=>label(p.name)},
      data:data.nodes.map(n=>({name:n.id,itemStyle:{color:n.id==='unit_revenue'?accent:undefined}})),
      links:data.links.map(l=>({...l})),lineStyle:{color:'source',opacity:.38,curveness:.52},
    }],
  };
  chart.setOption(opts);
  chart.on('click', p => {
    if (!p.data || typeof p.data !== 'object') return;
    const d=p.data as {name?:string,target?:string};
    const id=p.dataType==='edge'?d.target:d.name;
    if(id)onPick(id);
  });
  const resize = new ResizeObserver(()=>chart.resize());resize.observe(host);
  return ()=>{resize.disconnect();chart.dispose();};
}

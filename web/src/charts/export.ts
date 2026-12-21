import { downloadBlob } from '../ui/download';

const SVG='http://www.w3.org/2000/svg';
const allowedTags=new Set([
  'svg','g','defs','path','rect','circle','ellipse','line','polyline','polygon',
  'text','tspan','clipPath','mask','linearGradient','radialGradient','stop',
]);
const allowedAttributes=new Set([
  'id','width','height','viewBox','preserveAspectRatio','x','y','x1','x2','y1','y2',
  'dx','dy','d','points','cx','cy','r','rx','ry','fill','stroke','fill-opacity',
  'stroke-width','stroke-opacity','stroke-dasharray','stroke-dashoffset','stroke-linecap',
  'stroke-linejoin','stroke-miterlimit','stroke-orientation','vector-effect','stroke-dashoffset',
  'fill-rule','clip-rule','clip-path','mask','opacity','transform','text-anchor','dominant-baseline',
  'alignment-baseline','font-size','font-family','font-weight','font-style','letter-spacing',
  'gradientTransform','gradientUnits','spreadMethod','offset','stop-color','stop-opacity',
]);

export interface Overlay {x:number;y:number;label:string;selected:boolean}
export interface ExportFigure {
  plot: SVGSVGElement;
  title: string;
  disclosure: string;
  background: string;
  panel: string;
  foreground: string;
  muted: string;
  accent: string;
  overlays?: Overlay[];
}

function item(tag:string, attrs:Record<string,string|number>={}, text?:string): SVGElement {
  const out=document.createElementNS(SVG,tag);
  for(const [name,value] of Object.entries(attrs))out.setAttribute(name,String(value));
  if(text!==undefined)out.textContent=text;
  return out;
}
function localValue(value:string) {
  if(/url\s*\(/i.test(value))return /^url\(#[A-Za-z][A-Za-z0-9_.:-]*\)$/.test(value.trim());
  return !/[<>]/.test(value) && !/(?:https?:|data:|blob:|javascript:|\/\/)/i.test(value);
}
/**
 * Build a text-and-geometry-only copy. Never pass a renderer's markup directly
 * to the file or image loader, and never retain href/style/foreignObject.
 */
function copySvg(source: Element): SVGElement | undefined {
  if(source.namespaceURI!==SVG || !allowedTags.has(source.localName))return;
  const copy=item(source.localName);
  for(const a of source.attributes) {
    if(allowedAttributes.has(a.name)&&localValue(a.value))copy.setAttribute(a.name,a.value);
  }
  if(source.localName==='line'&&!copy.hasAttribute('stroke')) {
    const computed=getComputedStyle(source);
    for (const name of ['stroke','stroke-width','stroke-opacity']) {
      const value=computed.getPropertyValue(name);
      if(localValue(value))copy.setAttribute(name,value);
    }
  }
  for(const child of source.childNodes){
    if(child.nodeType===Node.TEXT_NODE && (source.localName==='text'||source.localName==='tspan'))
      copy.append(document.createTextNode(child.textContent??''));
    else if(child.nodeType===Node.ELEMENT_NODE){
      const inner=copySvg(child as Element);if(inner)copy.append(inner);
    }
  }
  return copy;
}
function lines(text:string,length:number){
  const rows:string[]=[];
  let line='';
  for(const token of (text.includes(' ') ? text.trim().split(/\s+/) : [...text])){
    const join=text.includes(' ')&&line?' ':'';
    if(line && line.length+join.length+token.length>length){rows.push(line);line=token;}
    else line+=join+token;
  }
  if(line)rows.push(line);
  return rows;
}
export function vectorFigure(spec:ExportFigure) {
  const plot=copySvg(spec.plot);
  if(!plot)throw new Error('chart_missing');
  const rect=spec.plot.getBoundingClientRect();
  const box=spec.plot.viewBox.baseVal;
  const width=Math.round(rect.width||box.width);
  const height=Math.round(rect.height||box.height);
  if(width<100||height<100||width>2400||height>1600)throw new Error('chart_bounds');
  const disclosure=lines(spec.disclosure,Math.max(32,Math.floor((width-26)/7)));
  const plotTop=39, foot=19+16*disclosure.length, total=plotTop+height+foot;
  const root=item('svg',{
    width,height:total,viewBox:'0 0 '+width+' '+total,role:'img',
    'aria-labelledby':'icerx-title icerx-description','font-family':'system-ui, sans-serif',
  });
  root.append(item('title',{id:'icerx-title'},spec.title),item('desc',{id:'icerx-description'},spec.disclosure),
    item('rect',{x:0,y:0,width,height:total,fill:spec.background}),
    item('text',{x:14,y:26,'font-size':17,'font-weight':700,fill:spec.foreground},spec.title));
  plot.setAttribute('x','0'); plot.setAttribute('y',String(plotTop));
  plot.setAttribute('width',String(width));plot.setAttribute('height',String(height));
  root.append(plot);
  for(const data of spec.overlays??[]){
    const center=data.x*width/100, vertical=plotTop+(data.y*height/100);
    const w=Math.round(width * .22);
    const label=lines(data.label,Math.max(10,Math.floor((w-9)/7.4))).slice(0,3);
    root.append(item('rect',{x:center-w/2,y:vertical-23,width:w,height:46,rx:5,
      fill:spec.panel,stroke:data.selected?spec.accent:spec.muted,'stroke-width':1}));
    label.forEach((value,index)=>root.append(item('text',{x:center,y:vertical+(index-(label.length-1)/2)*13+4,
      'text-anchor':'middle','font-size':11,'font-weight':600,fill:data.selected?spec.accent:spec.foreground},value)));
  }
  disclosure.forEach((value,index)=>root.append(item('text',{x:14,y:plotTop+height+16+index*16,fill:spec.muted,'font-size':12},value)));
  const xml=new XMLSerializer().serializeToString(root);
  return {blob:new Blob([xml],{type:'image/svg+xml;charset=utf-8'}),width,height:total};
}

export async function pngFromSvg(blob:Blob,width:number,height:number):Promise<Blob> {
  const url=URL.createObjectURL(blob);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    const canvas=document.createElement('canvas');
    const scale=Math.min(2,2800/Math.max(width,height));
    canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
    const context=canvas.getContext('2d');
    if(!context)throw new Error('canvas_unavailable');
    context.drawImage(image,0,0,canvas.width,canvas.height);
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('png_unavailable')),'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
export async function exportFigure(spec:ExportFigure,format:'svg'|'png',name:string){
  const {blob,width,height}=vectorFigure(spec);
  const output=format==='svg'?blob:await pngFromSvg(blob,width,height);
  downloadBlob(name+'.'+format,output);
}

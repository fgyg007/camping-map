import L from 'leaflet';
import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';

const PLANET='https://tiles.openfreemap.org/planet';
const TEMPLATE=/^https:\/\/tiles\.openfreemap\.org\/planet\/[a-zA-Z0-9_-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/;
const CREDIT='<a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> '+
 '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> 数据 '+
 '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>';
const SIZE=512;

async function read(url,signal){
 const response=await fetch(url,{signal,credentials:'omit',redirect:'error'});
 if(!response.ok||response.status===204)throw Error('底图服务暂时不可用');
 return response;
}

// Draw in CSS pixels. Above the native zoom limit, project the relevant part
// of the parent vector tile again so roads and text keep their normal widths.
function paint(canvas,layers,zoom,scale,left,top){
 const ctx=canvas.getContext('2d');
 const ratio=canvas.width/SIZE;
 ctx.scale(ratio,ratio);
 ctx.lineCap='round';
 ctx.lineJoin='round';
 ctx.fillStyle='#f5f2e8';
 ctx.fillRect(0,0,SIZE,SIZE);

 function each(name,draw){
  const layer=layers[name];
  if(!layer)return;
  const k=SIZE*scale/layer.extent;
  for(let i=0;i<layer.length;i++){
   const feature=layer.feature(i);
   if(scale>1){
    const [x0,y0,x1,y1]=feature.bbox();
    if(x1*k<left-8||x0*k>left+SIZE+8||y1*k<top-8||y0*k>top+SIZE+8)continue;
   }
   draw(feature,feature.properties,k);
  }
 }
 function trace(path,feature,k){
  for(const line of feature.loadGeometry()){
   path.moveTo(line[0].x*k-left,line[0].y*k-top);
   for(let i=1;i<line.length;i++)path.lineTo(line[i].x*k-left,line[i].y*k-top);
  }
 }
 function areas(name,palette){
  each(name,(f,p,k)=>{
   const color=typeof palette==='string'?palette:palette[p.class];
   if(f.type!==3||!color)return;
   ctx.beginPath();
   trace(ctx,f,k);
   ctx.fillStyle=color;
   ctx.fill('evenodd');
  });
 }
 areas('landuse',{residential:'#ece9e1',industrial:'#e4e2de',park:'#c7e0bd',cemetery:'#d7e5ce'});
 areas('landcover',{wood:'#c9dfbc',grass:'#dce9c9',farmland:'#ecebcf',wetland:'#d0e4d7'});
 areas('park','#cce6c080');
 areas('water','#add8e7');
 each('waterway',(f,p,k)=>{
  if(f.type!==2)return;
  ctx.beginPath();
  trace(ctx,f,k);
  ctx.strokeStyle='#91c8dd';
  ctx.lineWidth=p.class==='river'?2.3:1;
  ctx.stroke();
 });
 if(zoom>=15)areas('building','#ddd7ca');

 // Paint local roads first, then arterial roads with a subtle casing.
 const styles=[
  ['path',15,1.1,'#aa997c'],['track',13,1.3,'#baa884'],['service',14,1.6,'#fffefa'],
  ['minor',11,1.8,'#fffefa'],['tertiary',9,2.3,'#fffefa'],['secondary',8,2.7,'#fff4bf'],
  ['primary',6,3.2,'#fbd689'],['trunk',5,3.6,'#f9bd77'],['motorway',4,4,'#f1a269']
 ];
 const roads=new Map(styles.filter(([,min])=>zoom>=min).map(([kind])=>[kind,new Path2D()]));
 each('transportation',(f,p,k)=>{
  if(f.type===2&&roads.has(p.class))trace(roads.get(p.class),f,k);
 });
 const weight=Math.max(.33,Math.min(2.6,(zoom-5)/7));
 for(const [kind,,width,color] of styles){
  const path=roads.get(kind);
  if(!path)continue;
  const trail=kind==='path'||kind==='track';
  if(trail)ctx.setLineDash([4,3]);
  else{
   ctx.strokeStyle='#b8ac94';
   ctx.lineWidth=width*weight+.95;
   ctx.stroke(path);
  }
  ctx.lineWidth=width*weight;
  ctx.strokeStyle=color;
  ctx.stroke(path);
  if(trail)ctx.setLineDash([]);
 }

 // Prefer settlement names over route labels. Keep text entirely within a
 // tile so neighboring canvases never show two clipped halves of a name.
 const labels=[];
 function collect(layer,priority,size,color){
  each(layer,(f,p,k)=>{
   const text=p['name:zh-Hans']||p['name:zh']||p.name||p.ref;
   if(!text||typeof text!=='string'||text.length>28||f.type===3)return;
   if(layer==='transportation_name'&&f.type!==2)return;
   const major=['country','state','city'].includes(p.class);
   for(const line of f.loadGeometry()){
    const visible=line.filter(pt=>pt.x*k>=left&&pt.x*k<=left+SIZE&&pt.y*k>=top&&pt.y*k<=top+SIZE);
    if(!visible.length)continue;
    const point=visible[Math.floor(visible.length/2)];
    labels.push({text,color,x:point.x*k-left,y:point.y*k-top,size:major?16:size,
     order:priority+(major?0:20)+Math.min(19,Number(p.rank)||0)});
    break;
   }
  });
 }
 collect('place',0,13,'#35493e');
 collect('water_name',24,13,'#276880');
 if(zoom>=11)collect('park',38,12,'#3c694b');
 if(zoom>=10)collect('transportation_name',50,12,'#6a523b');
 ctx.textAlign='center';
 ctx.textBaseline='middle';
 ctx.strokeStyle='#fffffff0';
 ctx.lineWidth=3;
 const boxes=[],seen=new Set();
 for(const {text,x,y,size,color} of labels.sort((a,b)=>a.order-b.order)){
  if(seen.has(text))continue;
  ctx.font=(size>=16?'bold ':'500 ')+size+'px system-ui, sans-serif';
  const w=ctx.measureText(text).width/2+6,h=size/2+5;
  if(w>88||x<w||x>SIZE-w||y<h||y>SIZE-h)continue;
  if(boxes.some(b=>Math.abs(b.x-x)<w+b.w+10&&Math.abs(b.y-y)<h+b.h+7))continue;
  boxes.push({x,y,w,h});
  seen.add(text);
  ctx.fillStyle=color;
  ctx.strokeText(text,x,y);
  ctx.fillText(text,x,y);
 }
}

export async function createRoadLayer(signal){
 const metadata=await (await read(PLANET,signal)).json();
 const template=metadata.tiles?.[0],max=metadata.maxzoom;
 if(typeof template!=='string'||!TEMPLATE.test(template)||!Number.isInteger(max)||max<0||max>24)
  throw Error('底图服务配置无效');
 // Leaflet's world is 256 px at zoom zero. Each 512 px canvas therefore
 // represents one source tile at zoom z-1, including the whole world at z=1.
 const layer=L.gridLayer({tileSize:SIZE,minZoom:0,minNativeZoom:1,maxZoom:19,noWrap:true,
  bounds:[[-85.051129,-180],[85.051129,180]],
  keepBuffer:0,updateWhenIdle:true,updateWhenZooming:false,attribution:CREDIT});
 const pending=new Map();
 function cancel(url,job){
  pending.delete(url);
  job.tiles.clear();
  job.controller.abort();
 }
 function cancelAll(){
  for(const [url,job] of pending)cancel(url,job);
 }
 signal?.addEventListener('abort',cancelAll,{once:true});
 layer.on('remove',()=>{
  signal?.removeEventListener('abort',cancelAll);
  cancelAll();
 });
 layer.on('tileunload',({tile})=>{
  for(const [url,job] of pending){
   if(job.tiles.delete(tile)&&!job.tiles.size)cancel(url,job);
  }
 });
 layer.createTile=function({x,y,z},done){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=SIZE*Math.min(2,window.devicePixelRatio||1);
  if(signal?.aborted)return canvas;
  const native=Math.min(max,z-1),scale=2**(z-1-native);
  const url=template.replace('{z}',native).replace('{x}',Math.floor(x/scale)).replace('{y}',Math.floor(y/scale));
  // Share only in-flight work for neighboring subtiles. The normal HTTP
  // cache is sufficient after completion, with no background downloads.
  let job=pending.get(url);
  if(!job){
   const controller=new AbortController();
   const data=read(url,controller.signal).then(r=>r.arrayBuffer()).then(bytes=>{
    const {layers}=new VectorTile(new PbfReader(bytes));
    if(!Object.keys(layers).length)throw Error('没有可显示的底图数据');
    return layers;
   });
   job={controller,data,tiles:new Set()};
   pending.set(url,job);
  }
  job.tiles.add(canvas);
  function finish(error){
   if(!job.tiles.delete(canvas))return;
   if(!job.tiles.size)pending.delete(url);
   if(error)canvas.width=canvas.width;
   done(error,canvas);
  }
  job.data.then(layers=>{
   if(job.tiles.has(canvas))paint(canvas,layers,z,scale,(x%scale)*SIZE,(y%scale)*SIZE);
  }).then(()=>finish(null),finish);
  return canvas;
 };
 return layer;
}

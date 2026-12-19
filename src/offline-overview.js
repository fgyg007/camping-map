import L from 'leaflet';
import url from './overview-map.json?url';

// Projected coordinates are millionths of a Web Mercator world. Build paths
// once, then redraw at the requested zoom without any external tile requests.
function path(rows,accept=()=>true){
 const shape=new Path2D();
 for(const row of rows){
  if(!accept(row[0]))continue;
  shape.moveTo(row[1],row[2]);
  for(let i=3;i<row.length;i+=2)shape.lineTo(row[i],row[i+1]);
 }
 return shape;
}

function prepare(data){
 return {
  land:path(data.land),lakes:path(data.lakes),
  rivers:path(data.rivers_lake_centerlines,rank=>rank<=5),
  streams:path(data.rivers_lake_centerlines,rank=>rank>5),
  highways:path(data.roads,rank=>rank<=3),
  roads:path(data.roads,rank=>rank>3),
  cities:data.cities,
 };
}

// Avoid collisions globally, including labels crossing the edge of a tile.
function labels(cities,zoom,scale){
 const kept=[];
 for(const [rank,x,y,name] of cities){
  if(zoom<3||rank>(zoom-3)*2)continue;
  const px=x*scale,py=y*scale,size=rank<=3?14:12;
  const width=(name.length+1)*size;
  if(kept.some(p=>Math.abs(p.x-px)<(p.width+width)/2+9&&Math.abs(p.y-py)<29))continue;
  kept.push({x:px,y:py,name,width,size});
 }
 return kept;
}

const SIZE=512;
function render(data,coords,names,scale){
 const canvas=document.createElement('canvas');
 const ratio=Math.min(2,window.devicePixelRatio||1);
 canvas.width=canvas.height=SIZE*ratio;
 const ctx=canvas.getContext('2d');
 const x=coords.x*SIZE,y=coords.y*SIZE,z=coords.z;
 ctx.scale(canvas.width/SIZE,canvas.height/SIZE);
 ctx.fillStyle='#bfdfeb';
 ctx.fillRect(0,0,SIZE,SIZE);
 ctx.translate(-x,-y);
 ctx.save();
 ctx.scale(scale,scale);
 ctx.fillStyle='#edf0de';
 ctx.fill(data.land,'evenodd');
 ctx.fillStyle='#b5dbea';
 ctx.fill(data.lakes,'evenodd');
 ctx.lineCap='round';
 ctx.lineJoin='round';
 function line(shape,color,width){
  ctx.strokeStyle=color;
  ctx.lineWidth=width/scale;
  ctx.stroke(shape);
 }
 if(z>=6)line(data.streams,'#afd5e5',1.1);
 if(z>=3)line(data.rivers,'#9bcadd',z>=8?2:1.2);
 if(z>=7){
  line(data.roads,'#d5d2b8',2.6);
  line(data.roads,'#fffef5',1.5);
 }
 if(z>=5){
  line(data.highways,'#dec599',z>=7?3:1.2);
  line(data.highways,'#fff3cf',z>=7?1.7:.6);
 }
 ctx.restore();
 ctx.textAlign='center';
 ctx.textBaseline='top';
 ctx.lineWidth=3.5;
 ctx.strokeStyle='#fffef8';
 for(const p of names){
  if(p.x<x-p.width||p.x>x+SIZE+p.width||p.y<y-24||p.y>y+SIZE+5)continue;
  ctx.fillStyle=p.size===14?'#354e44':'#51635d';
  ctx.beginPath();
  ctx.arc(p.x,p.y,p.size===14?3:2,0,Math.PI*2);
  ctx.stroke();
  ctx.fill();
  ctx.font='600 '+p.size+'px system-ui,sans-serif';
  ctx.strokeText(p.name,p.x,p.y+5);
  ctx.fillText(p.name,p.x,p.y+5);
 }
 return canvas;
}

let cached;
export async function offlineLayer(){
 cached??=fetch(url).then(response=>{
  if(!response.ok)throw Error('简图资源不可用');
  return response.json();
 }).then(prepare).catch(err=>{cached=null;throw err;});
 const data=await cached;
 let zoom,names;
 const layer=L.gridLayer({className:'overview-offline',tileSize:SIZE,noWrap:true,keepBuffer:1});
 layer.createTile=coords=>{
  const scale=256*2**coords.z/1e6;
  if(zoom!==coords.z){
   zoom=coords.z;
   names=labels(data.cities,zoom,scale);
  }
  return render(data,coords,names,scale);
 };
 return layer;
}

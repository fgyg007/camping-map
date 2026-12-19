import React,{useEffect,useMemo,useRef,useState} from 'react';
import L from 'leaflet';
import {Capacitor} from '@capacitor/core';
import {DomesticMap} from './domestic-map.jsx';
import {ArrowLeft,MapPin,Maximize2} from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import './place-overview.css';

const TILE_URL='https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_CREDIT='© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap 贡献者</a>';
const isPoint=p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;
const pointXY=p=>[Math.max(-85.0511,Math.min(85.0511,p.lat)),p.lng];

// Group coincident pins without moving the saved coordinates; the map lets
// people choose the exact record rather than selecting whichever pin is on top.
function groupPins(places){
 const groups=new Map();
 for(const p of places){
  const key=pointXY(p).map(n=>n.toFixed(5)).join(',');
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(p);
 }
 return groups;
}

// No third-party requests until the user selects an online map. A single missing tile must never
// take down the other tiles or the independent local marker layer.
function useBasemap(map,hasPoints){
 const [request,setRequest]=useState(null);
 const [status,setStatus]=useState('idle');
 function choose(source,automatic=false){
  setStatus(!source?'idle':automatic?'fallback':'loading');
  setRequest(source?{source,automatic}:null);
 }
 useEffect(()=>{
  if(!hasPoints){choose(null);return;}
  const instance=map.current;
  if(!request||!instance)return;
  const controller=new AbortController();
  const {signal}=controller;
  const credit=L.control.attribution({position:'bottomleft',prefix:false}).addTo(instance);
  let layer,timer,loaded=false,missing=false;
  function unavailable(){
   if(signal.aborted)return;
   if(loaded){setStatus('partial');return;}
   controller.abort();
   if(request.source==='standard')choose('roads',true);
   else{setRequest(null);setStatus('failed');}
  }
  function begin(){
   clearTimeout(timer);
   missing=false;
   setStatus(!loaded&&request.automatic?'fallback':'loading');
   timer=setTimeout(unavailable,10000);
  }
  function complete(){
   if(signal.aborted)return;
   clearTimeout(timer);
   if(!loaded)unavailable();
   else setStatus(missing?'partial':'ready');
  }
  const events={
   loading:begin,
   tileload:()=>{loaded=true;},
   tileerror:()=>{missing=true;},
   load:complete
  };
  async function attach(){
   begin();
   const tiles=request.source==='standard'?
    L.tileLayer(TILE_URL,{maxZoom:19,noWrap:true,attribution:OSM_CREDIT,
     referrerPolicy:Capacitor.isNativePlatform()?'no-referrer':'strict-origin-when-cross-origin'}):
    await (await import('./road-tiles.js')).createRoadLayer(signal);
   if(signal.aborted)return;
   layer=tiles;
   layer.on(events).addTo(instance);
  }
  attach().catch(unavailable);
  return ()=>{
   clearTimeout(timer);
   controller.abort();
   layer?.off(events).remove();
   credit.remove();
  };
 },[request,hasPoints,map]);
 return {source:request?.source,status,choose};
}

export function PlaceOverview({places,onSelect,onClose,openBaidu,nearbyOrigin}){
 const canvas=useRef(null),map=useRef(null),markers=useRef(null),select=useRef(onSelect);
 const [nearby,setNearby]=useState(null),[selected,setSelected]=useState(null);
 const points=useMemo(()=>places.filter(isPoint),[places]);
 const [comparison,setComparison]=useState(null);
 const visible=useMemo(()=>{
  if(!comparison)return points;
  const subset=comparison.map(id=>points.find(p=>p.id===id)).filter(Boolean);
  return subset.length>=2?subset:points;
 },[comparison,points]);
 const comparing=visible!==points;
 const groups=useMemo(()=>groupPins(visible),[visible]);
 const {source,status,choose}=useBasemap(map,Boolean(points.length));
 const [local,setLocal]=useState('loading');
 function compare(ids){
  choose(null);
  setSelected(ids[0]);
  setComparison(ids);
 }
 function openGroup(group){
  if(group.length===1)select.current(group[0].id);
  else setNearby(group);
 }
 function viewPlace(id){
  setSelected(id);
  setNearby(null);
  onSelect(id,comparing?visible:null);
 }
 select.current=viewPlace;
 function focusPoint(id){
  const point=points.find(p=>p.id===id);
  if(!point)return;
  setSelected(id);
  setNearby(null);
  map.current?.setView(pointXY(point),source?Math.max(14,map.current.getZoom()):9,{animate:false});
 }

 function fitPoints(){
  const instance=map.current;
  if(!instance||!points.length)return;
  instance.invalidateSize({pan:false});
  const frame=nearbyOrigin&&!comparing?[nearbyOrigin,...visible]:visible;
  if(frame.length===1)instance.setView(pointXY(frame[0]),source?12:8);
  else instance.fitBounds(L.latLngBounds(frame.map(pointXY)),{paddingTopLeft:[32,40],paddingBottomRight:[36,32],maxZoom:source?13:comparing||nearbyOrigin?11:8,animate:false});
 }

 useEffect(()=>{
  if(!canvas.current||!points.length)return;
  const instance=L.map(canvas.current,{zoomControl:false,attributionControl:false,minZoom:0,maxZoom:19,
    maxBounds:[[-85.0511,-180],[85.0511,180]],maxBoundsViscosity:1}).setView([30,110],4);
  map.current=instance;
  markers.current=L.layerGroup().addTo(instance);
  L.control.scale({position:'bottomleft',imperial:false,maxWidth:85}).addTo(instance);
  L.control.zoom({position:'bottomright',zoomInTitle:'放大地图',zoomOutTitle:'缩小地图'}).addTo(instance);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>instance.invalidateSize({pan:false})):null;
  observer?.observe(canvas.current);
  return ()=>{
   observer?.disconnect();instance.remove();map.current=null;markers.current=null;
  };
 },[Boolean(points.length)]);

 useEffect(()=>{
  const instance=map.current;
  if(!instance||source)return;
  let cancelled=false,layer;
  if(instance.getZoom()>10&&!comparing)instance.setZoom(9,{animate:false});
  setLocal('loading');
  import('./offline-overview.js').then(module=>module.offlineLayer()).then(base=>{
   if(cancelled)return;
   layer=base;
   layer.addTo(instance);
   setLocal('ready');
  }).catch(()=>{if(!cancelled)setLocal('failed');});
  return ()=>{cancelled=true;layer?.remove();};
 },[Boolean(points.length),source]);

 useEffect(()=>{
  if(!markers.current)return;
  markers.current.clearLayers();
  setNearby(null);
  if(nearbyOrigin&&!comparing){
   L.circleMarker(pointXY(nearbyOrigin),{radius:7,color:'#fff',weight:3,fillColor:'#2572c9',fillOpacity:1})
    .bindTooltip('当前位置').addTo(markers.current);
  }
  for(const group of groups.values()){
   const count=group.length;
   const title=count===1?group[0].name+(group[0].demo?'（演示）':''):`这里有 ${count} 个地点`;
   const pin=comparing?group.map(p=>visible.indexOf(p)+1).join('·'):(count===1?'•':count);
   const icon=L.divIcon({className:'place-overview-pin',html:`<span aria-hidden="true">${pin}</span>`,
    iconSize:[31,35],iconAnchor:[15,34],tooltipAnchor:[0,-30]});
   const marker=L.marker(pointXY(group[0]),{icon,title,keyboard:true,riseOnHover:true}).addTo(markers.current);
   const label=document.createElement('span');
   label.textContent=title;
   marker.bindTooltip(label,{direction:'top'});
   marker.getElement()?.setAttribute('aria-label',`地图图钉：${title}`);
   marker.on('click',()=>openGroup(group));
  }
  fitPoints();
 },[groups,nearbyOrigin]);

 return <section className="place-overview" aria-label="地图总览">
  <div className="place-overview-heading">
   <div><h2>地图总览</h2><p>{comparing?'野泊同看 · 已选 '+visible.length+' 处':points.length+(nearbyOrigin?' 个地点 · 附近营地'+(points.length?' · 蓝点为当前位置':''):' 个地点 · 不受列表筛选影响')}</p></div>
   <button type="button" onClick={onClose}><ArrowLeft size={15} aria-hidden="true"/>返回列表</button>
  </div>
  {points.length>0?<>
  {comparing&&<div className="comparison-summary"><span>图钉编号按行程顺序排列</span><button type="button" onClick={()=>setComparison(null)}>显示全部地点</button></div>}
  <DomesticMap points={points} visible={visible} id={selected} onChange={focusPoint} onCompare={compare} openBaidu={openBaidu}/>
  <div className="place-overview-actions">
   <div role="group" aria-label="地图模式" className="map-modes">
    <button type="button" aria-pressed={!source} onClick={()=>choose(null)}>离线简图</button>
    <button type="button" aria-pressed={source==='standard'} onClick={()=>choose('standard')}>在线地图</button>
    <button type="button" aria-pressed={source==='roads'} onClick={()=>choose('roads')}>在线路网</button>
   </div>
   <button type="button" aria-label="查看全部图钉" title="查看全部图钉" onClick={fitPoints}><Maximize2 size={15}/>全览</button>
  </div>
  <div className="basemap-message" role="status">
   {status==='failed'?<p className="warning">在线底图暂时无法加载，已切回本地显示。<button type="button" onClick={()=>choose('standard')}>重试</button></p>:
    status==='partial'?<p className="warning">部分区域未加载，已保留可见道路。<button type="button" onClick={()=>choose(source)}>重试</button></p>:
    status==='loading'?<p>正在加载{source==='roads'?'在线路网':'在线地图'}…</p>:
    status==='fallback'?<p>在线地图未响应，正在切换到在线路网…</p>:
    !source?<p>{local==='ready'?'离线简图只显示大致方位，详细道路请点上方看点。':local==='failed'?'简图未能读取，仍可查看本机图钉。':'正在打开离线简图…'}</p>:
    <p>{source==='roads'?'在线路网 · OpenFreeMap':'在线地图 · OpenStreetMap'}，仅供位置参考。</p>}
  </div>
  <div className="place-overview-frame">
   <div className="place-overview-canvas" ref={canvas} aria-label={comparing?'所选营地图钉':'全部地点图钉'}/>
   {!source&&local==='ready'&&<span className="place-overview-mode">Natural Earth · 概览</span>}
  </div>
  {nearby&&<section className="place-overview-nearby" aria-label="同一位置的图钉">
   <h3>这一处有 {nearby.length} 个地点</h3>
   <div>{nearby.map(p=><button key={p.id} type="button" onClick={()=>viewPlace(p.id)}><MapPin size={15} aria-hidden="true"/>{p.name}{p.demo?'（演示）':''}</button>)}</div>
   <button type="button" onClick={()=>setNearby(null)}>收起该位置</button>
  </section>}
  <details className="place-overview-directory"><summary>按名称查看图钉（{visible.length}）</summary>
   <div>{visible.map((p,index)=><button key={p.id} type="button" onClick={()=>viewPlace(p.id)}><MapPin size={15} aria-hidden="true"/>{comparing?(index+1)+' · ':''}{p.name}{p.demo?'（演示）':''}</button>)}</div>
  </details></>:<p className="place-overview-empty">{nearbyOrigin?'范围内没有匹配的营地，请调整距离或返回列表修改筛选。':'这里还没有图钉，添加第一个地点后就会显示在地图上。'}</p>}
 </section>;
}

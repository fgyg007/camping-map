import React,{useEffect,useRef,useState} from 'react';
import {LocateFixed,Radar,RefreshCw,X} from 'lucide-react';
import {locateOnce,formatDistance} from './location.js';
import './location-actions.css';

export function useCampLocation(onCreate,modalOpen,view){
 const [point,setPoint]=useState(null),[radius,setRadius]=useState(20);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef(0);
 function cancel(){request.current++;setBusy(false);setError('');}
 function exit(){cancel();setPoint(null);setRadius(20);}
 useEffect(()=>{
  cancel();
  return ()=>{request.current++;};
 },[modalOpen,view]);
 async function locate(action){
  if(busy)return;
  const id=++request.current;
  setBusy(true);setError('');
  try{
   const result=await locateOnce();
   if(id!==request.current)return;
   if(action==='save')onCreate(result);
   else setPoint(result);
  }catch(err){
   if(id===request.current)setError(err.message);
  }finally{if(id===request.current)setBusy(false);}
 }
 return {point,radius,setRadius,locate,busy,error,cancel,exit};
}

export function CampActions({location,showMap,children}){
 const {point,radius,setRadius,locate,busy,error,cancel,exit}=location;
 return <>
  {!showMap&&<div className="camp-actions">
   <button type="button" disabled={busy} onClick={()=>locate('save')}><LocateFixed size={16}/>收藏当前位置</button>
   <button type="button" disabled={busy} aria-pressed={!!point} onClick={()=>locate('nearby')}>
    {point?<RefreshCw size={16}/>:<Radar size={16}/>}{point?'更新定位':'附近营地'}
   </button>
   {children}
  </div>}
  {busy&&<div className="position-message" role="status">正在获取当前位置…<button type="button" onClick={cancel}>取消定位</button></div>}
  {error&&<div className="position-message warning" role="alert">{error}{point?'仍使用上一次的位置。':''}<button type="button" onClick={cancel} aria-label="关闭定位提示"><X size={16}/></button></div>}
  {point&&<section className="nearby-bar" aria-label="附近营地">
   <span>定位精度约 {formatDistance(point.accuracy)} · 按直线距离筛选</span>
   <div>{[5,20,50].map(km=><button type="button" key={km} aria-pressed={radius===km} onClick={()=>setRadius(km)}>{km} 公里</button>)}
    <button type="button" onClick={exit}>退出附近</button></div>
  </section>}
 </>;
}

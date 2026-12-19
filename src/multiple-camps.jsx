import React,{useState} from 'react';
import {ArrowUpRight,ArrowUp,ArrowDown,X,ChevronDown,MapPin} from 'lucide-react';
import {amapMarkersUrl} from './coordinates.js';
import {routeSections,googleRouteUrl,baiduRouteUrl,GOOGLE_MOBILE_STOPS,MAX_CAMPS} from './camp-routes.js';

function browserPlatform(){
 if(/Android/i.test(navigator.userAgent))return 'android';
 if(/iPhone|iPod|iPad/i.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1))return 'ios';
 return 'web';
}
function External({href,children}){
 return <a href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={14} aria-hidden="true"/></a>;
}

function RouteOptions({provider,chosen,openBaidu,platform}){
 const [notice,setNotice]=useState('');
 const [busy,setBusy]=useState(false);
 const baidu=provider==='baidu';
 const sections=routeSections(chosen,baidu?2:GOOGLE_MOBILE_STOPS);
 const appUrl=baidu&&platform!=='web'&&!openBaidu?baiduRouteUrl(chosen,platform):null;
 async function launch(){
  setBusy(true);
  setNotice('');
  try{
   await openBaidu(chosen.map(({lat,lng})=>({lat,lng})));
  }catch{
   setNotice('未能打开百度地图 App，请用下方网页路线。');
  }finally{setBusy(false);}
 }
 return <section className="route-options" aria-label={baidu?'百度路线选项':'谷歌路线选项'}>
  {baidu&&(openBaidu||appUrl)&&<div className="route-app">
   {openBaidu?<button type="button" disabled={busy} onClick={launch}>用百度地图 App 打开全程<ArrowUpRight size={14}/></button>:
    <a href={appUrl} rel="noreferrer">用百度地图 App 打开全程<ArrowUpRight size={14}/></a>}
   {notice?<p role="alert">{notice}</p>:<p>请核对途经点。若未安装或未显示全部地点，可用下方网页路线。</p>}
  </div>}
  <p>{baidu?(sections.length>1?'百度网页每次打开一段，请按顺序查看。':'百度网页版'):
   '谷歌手机网页每段最多 5 处，已按顺序拆分。'}</p>
  <div className="route-links">
   {sections.map(({start,end,stops},index)=><External key={start} href={baidu?baiduRouteUrl(stops):googleRouteUrl(stops)}>
    {sections.length>1?'第 '+(index+1)+' 段 · ':''}{start+1} → {end+1}
   </External>)}
  </div>
 </section>;
}

export function MultipleCamps({points,chosen,change,onCompare,openBaidu}){
 const [provider,setProvider]=useState(null);
 const [search,setSearch]=useState('');
 const platform=browserPlatform();
 const full=chosen.length>=MAX_CAMPS,ready=chosen.length>=2;
 const splitGoogle=(platform!=='web'||openBaidu)&&chosen.length>GOOGLE_MOBILE_STOPS;
 const singleBaidu=platform==='web'&&!openBaidu&&chosen.length===2;
 const ids=chosen.map(p=>p.id);
 const matches=points.filter(p=>p.name.toLowerCase().includes(search.trim().toLowerCase()));
 function update(next){
  setProvider(null);
  change(next);
 }
 function remove(id){update(ids.filter(value=>value!==id));}
 function move(index,step){
  const next=ids.slice();
  const [id]=next.splice(index,1);
  next.splice(index+step,0,id);
  update(next);
 }
 function expand(name){setProvider(provider===name?null:name);}
 return <section className="domestic-multiple" aria-label="多点看营地">
  {points.length>10&&<input type="search" aria-label="搜索可选营地" placeholder="搜索营地名称" value={search} onChange={e=>setSearch(e.target.value)}/>}
  <div className="domestic-options" role="group" aria-label="选择多处营地">
   {matches.map(p=>{
    const checked=ids.includes(p.id);
    return <label key={p.id}>
     <input type="checkbox" checked={checked} disabled={full&&!checked}
      onChange={()=>checked?remove(p.id):update([...ids,p.id])}/>
     {p.demo?'演示 · ':''}{p.name}
    </label>;
   })}
   {!matches.length&&<p>没有匹配的营地</p>}
  </div>
  <div className="trip-order">
   <span role="status">{full?'已选满 10 处':ready?'行程顺序 · 已选 '+chosen.length+' 处':'请选择 2–10 处 · 已选 '+chosen.length+' 处'}</span>
   {chosen.length>0&&<button type="button" onClick={()=>update([])}>清空选择</button>}
  </div>
  {chosen.length>0&&<ol className="domestic-picked" aria-label="行程顺序">
   {chosen.map((p,index)=><li key={p.id}>
    <b>{index+1}</b><span>{p.name}</span>
    <button type="button" disabled={!index} onClick={()=>move(index,-1)} aria-label={'上移'+p.name}><ArrowUp size={16}/></button>
    <button type="button" disabled={index===chosen.length-1} onClick={()=>move(index,1)} aria-label={'下移'+p.name}><ArrowDown size={16}/></button>
    <button type="button" onClick={()=>remove(p.id)} aria-label={'移除'+p.name}><X size={16}/></button>
   </li>)}
  </ol>}
  <div className="trip-actions">
   <button type="button" disabled={!ready} onClick={onCompare}>野泊同看<MapPin size={14} aria-hidden="true"/></button>
   {ready?<External href={amapMarkersUrl(chosen)}>高德同看</External>:<button type="button" disabled>高德同看</button>}
   {singleBaidu?<External href={baiduRouteUrl(chosen)}>百度路线</External>:
    <button type="button" disabled={!ready} aria-expanded={provider==='baidu'} onClick={()=>expand('baidu')}>百度路线<ChevronDown size={14}/></button>}
   {ready&&!splitGoogle?<External href={googleRouteUrl(chosen)}>谷歌路线</External>:
    <button type="button" disabled={!ready} aria-expanded={provider==='google'} onClick={()=>expand('google')}>谷歌路线<ChevronDown size={14}/></button>}
  </div>
  {ready&&provider&&<RouteOptions key={provider} provider={provider} chosen={chosen} platform={platform} openBaidu={openBaidu}/>}
  <p>野泊同看仅在本机显示。外部地图按顺序接收所选坐标，首站出发，末站到达。</p>
 </section>;
}

import React,{useState} from 'react';
import {ArrowUpRight,ChevronDown} from 'lucide-react';
import {amapMarkersUrl} from './coordinates.js';
import {baiduMarkerUrl,googleMarkerUrl} from './data.js';
import {MultipleCamps} from './multiple-camps.jsx';
import './domestic-map.css';

const label=point=>point.demo?'演示 · '+point.name:point.name;

function MapLink({href,children}){
 return <a href={href} target="_blank" rel="noopener noreferrer">
  {children}<ArrowUpRight size={14} aria-hidden="true"/>
 </a>;
}

export function DomesticMap({points,visible,id,onChange,onCompare,openBaidu}){
 const [expanded,setExpanded]=useState(false);
 const [ids,setIds]=useState([]);
 const chosen=ids.map(key=>points.find(p=>p.id===key)).filter(Boolean);
 const current=visible.find(p=>p.id===id)??visible.find(p=>!p.demo)??visible[0];
 const picking=expanded&&points.length>1;
 if(!current)return null;
 function compare(){
  onCompare(chosen.map(p=>p.id));
  setExpanded(false);
 }
 return <section className="domestic-map" aria-label="地图看点">
  <div className={'domestic-actions'+(picking?' is-picking':'')}>
   <div className="domestic-choice">
    {picking?<strong>按顺序勾选营地</strong>:
     <select aria-label="选择看点营地" value={current.id} onChange={event=>onChange(event.target.value)}>
      {visible.map((p,index)=><option key={p.id} value={p.id}>{visible===points?'':(index+1)+' · '}{label(p)}</option>)}
     </select>}
    {points.length>1&&<button type="button" aria-expanded={picking} onClick={()=>setExpanded(!expanded)}>
     多点看营地<ChevronDown size={14} aria-hidden="true"/>
    </button>}
   </div>
   {!picking&&<>
    <MapLink href={amapMarkersUrl([current])}>高德看点</MapLink>
    <MapLink href={baiduMarkerUrl(current)}>百度看点</MapLink>
    <MapLink href={googleMarkerUrl(current)}>谷歌看点</MapLink>
   </>}
  </div>
  {picking?<MultipleCamps points={points} chosen={chosen} change={setIds} onCompare={compare} openBaidu={openBaidu}/>:
   <p>看点只发送所选坐标。{points.length>1&&'多点可同时看营地或规划路线。'}</p>}
 </section>;
}

// All destinations here are stored WGS-84 coordinates. Never include names,
// notes, record IDs or photos in third-party route requests.
import {AMAP_MAX_MARKERS} from './coordinates.js';

export const MAX_CAMPS=AMAP_MAX_MARKERS;
export const GOOGLE_MOBILE_STOPS=5; // two endpoints and up to three waypoints

function valid(points){
 return Array.isArray(points)&&points.length>=2&&points.length<=MAX_CAMPS&&
  points.every(p=>Number.isFinite(p?.lat)&&Math.abs(p.lat)<=90&&
   Number.isFinite(p?.lng)&&Math.abs(p.lng)<=180);
}
const pair=p=>p.lat+','+p.lng;

// Consecutive legs share an endpoint so no intermediate camp gets skipped.
export function routeSections(points,limit){
 if(!valid(points)||!Number.isInteger(limit)||limit<2)return [];
 const legs=[];
 for(let start=0;start<points.length-1;start+=limit-1){
  const stops=points.slice(start,start+limit);
  legs.push({start,end:start+stops.length-1,stops});
 }
 return legs;
}

export function googleRouteUrl(points){
 if(!valid(points))return null;
 const query=new URLSearchParams({api:'1',origin:pair(points[0]),
  destination:pair(points.at(-1)),travelmode:'driving'});
 if(points.length>2)query.set('waypoints',points.slice(1,-1).map(pair).join('|'));
 return 'https://www.google.com/maps/dir/?'+query;
}

export function baiduRouteUrl(points,platform='web'){
 if(!valid(points))return null;
 const query=new URLSearchParams({origin:pair(points[0]),destination:pair(points.at(-1)),
  mode:'driving',coord_type:'wgs84'});
 if(platform==='web'){
  if(points.length!==2)return null; // Web direction only supports endpoints.
  query.set('region','全国');
  query.set('output','html');
  query.set('src','webapp.jlmac.yebo');
  return 'https://api.map.baidu.com/direction?'+query;
 }
 if(platform!=='android'&&platform!=='ios')return null;
 if(points.length>2){
  const viaPoints=points.slice(1,-1).map(({lat,lng},index)=>({name:'地点'+(index+2),lat,lng}));
  query.set('viaPoints',JSON.stringify({viaPoints}));
 }
 query.set('src',platform==='android'?'andr.jlmac.yebo':'ios.jlmac.yebo');
 // The Android browser scheme differs from the one used by the native app.
 return (platform==='android'?'bdapp':'baidumap')+'://map/direction?'+query;
}

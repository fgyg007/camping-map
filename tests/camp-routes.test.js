import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baiduRouteUrl,googleRouteUrl,routeSections,GOOGLE_MOBILE_STOPS} from '../src/camp-routes.js';
const camps=Array.from({length:10},(_,i)=>({lat:30+i/10,lng:120+i,name:'私有地点'+i,id:'private',notes:'private'}));
const pair=p=>p.lat+','+p.lng;

test('Google routes use selected endpoints and ordered, anonymized intermediate stops',()=>{
 for(let count=2;count<=10;count++){
  const selected=camps.slice(0,count).reverse();
  const google=new URL(googleRouteUrl(selected));
  assert.equal(google.origin+google.pathname,'https://www.google.com/maps/dir/');
  assert.deepEqual(Object.fromEntries(google.searchParams),{
   api:'1',travelmode:'driving',origin:pair(selected[0]),destination:pair(selected.at(-1)),
   ...(count>2?{waypoints:selected.slice(1,-1).map(pair).join('|')}:{})
  });
 }
});

test('mobile Google and Baidu web segments overlap by exactly one stop without losing a camp',()=>{
 for(const limit of [GOOGLE_MOBILE_STOPS,2]){
  const legs=routeSections(camps,limit);
  assert.deepEqual(legs.map(l=>[l.start,l.end]),limit===5?[[0,4],[4,8],[8,9]]:camps.slice(1).map((_,i)=>[i,i+1]));
  assert.deepEqual([legs[0].stops[0],...legs.flatMap(l=>l.stops.slice(1))],camps);
  assert.ok(legs.every(l=>l.stops.length<=limit&&l.stops.length>=2));
 }
 assert.equal(baiduRouteUrl(camps),null);
 const url=new URL(baiduRouteUrl(camps.slice(0,2)));
 assert.equal(url.origin+url.pathname,'https://api.map.baidu.com/direction');
 assert.deepEqual(Object.fromEntries(url.searchParams),{
  origin:'30,120',destination:'30.1,121',mode:'driving',coord_type:'wgs84',
  region:'全国',output:'html',src:'webapp.jlmac.yebo'
 });
});

test('Baidu app protocols encode viaPoints exactly once with WGS-84 and no private fields',()=>{
 for(const platform of ['android','ios']){
  const u=new URL(baiduRouteUrl(camps,platform));
  assert.equal(u.protocol,platform==='android'?'bdapp:':'baidumap:');
  assert.equal(u.host+u.pathname,'map/direction');
  assert.equal(u.searchParams.get('origin'),pair(camps[0]));
  assert.equal(u.searchParams.get('destination'),pair(camps[9]));
  assert.equal(u.searchParams.get('coord_type'),'wgs84');
  assert.deepEqual(JSON.parse(u.searchParams.get('viaPoints')),{viaPoints:camps.slice(1,-1).map(({lat,lng},i)=>({lat,lng,name:'地点'+(i+2)}))});
  assert.ok(!new URL(baiduRouteUrl(camps.slice(0,2),platform)).searchParams.has('viaPoints'));
 }
});

test('invalid route selections never produce a partial route',()=>{
 for(const points of [null,[],[camps[0]],[...camps,camps[0]],[camps[0],null],[camps[0],{lat:90,lng:181}]]){
  assert.equal(baiduRouteUrl(points,'ios'),null);
  assert.equal(googleRouteUrl(points),null);
  assert.deepEqual(routeSections(points,5),[]);
 }
});

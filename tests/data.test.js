import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePlace,parseBackup,navigationUrl,baiduMarkerUrl,googleMarkerUrl,samples} from '../src/data.js';
test('coordinates must be finite and within WGS-84 range',()=>{for(const [lat,lng] of [[91,10],[10,181],['',10],[null,10],['oops',10]])assert.throws(()=>validatePlace({...samples[0],lat,lng}));assert.equal(validatePlace({...samples[0],lat:0,lng:0}).lat,0)});
test('backup round trip and duplicate protection',()=>{assert.equal(parseBackup(JSON.stringify({version:1,places:samples})).length,3);assert.throws(()=>parseBackup(JSON.stringify({version:3,places:samples})));assert.throws(()=>parseBackup(JSON.stringify({version:1,places:[samples[0],samples[0]]})));});
test('untrusted backup fields validated and unexpected fields removed',()=>{assert.throws(()=>validatePlace({...samples[0],facilities:['fake']}));assert.throws(()=>validatePlace({...samples[0],heightLimit:-1}));assert.equal(validatePlace({...samples[0],injected:'bad'}).injected,undefined);});
test('navigation uses latitude longitude and API flag',()=>{const u=new URL(navigationUrl({...samples[0],lat:-30,lng:120}));assert.equal(u.searchParams.get('api'),'1');assert.equal(u.searchParams.get('destination'),'-30,120');});

import {wgsToGcj,toWgs,amapRoute,amapMarkersUrl} from '../src/coordinates.js';
const near=(actual,expected,t=1e-6)=>assert.ok(Math.abs(actual-expected)<t,[actual,expected].join(' != '));
test('known WGS to GCJ fixture and inverse',()=>{
 const w={lat:39.908823,lng:116.39747}, g=wgsToGcj(w);
 near(g.lat,39.9102265); near(g.lng,116.4037136);
 const back=toWgs(g.lat,g.lng,'gcj02'); near(back.lat,w.lat); near(back.lng,w.lng);
});
test('BD-09 lat/lng fixture converts back to WGS',()=>{
 const w=toWgs(39.9165658,116.4100865,'bd09'); near(w.lat,39.908823,0.00003); near(w.lng,116.39747,0.00003);
});
test('reject ambiguous or invalid input and preserve normal GPS abroad',()=>{
 for(const x of ['', ' ', false, null, Infinity, 91])assert.throws(()=>toWgs(x,120));
 assert.throws(()=>toWgs(30,120,'bogus'));assert.throws(()=>toWgs(-33,151,'gcj02'));
 assert.deepEqual(toWgs(-33,151),{lat:-33,lng:151});assert.equal(amapRoute({lat:-33,lng:151}),null);
});
test('AMap HTTPS link uses GCJ longitude first and shares no notes or label',()=>{
 const u=new URL(amapRoute({lat:39.908823,lng:116.39747,name:'private',notes:'private'}));
 assert.equal(u.origin,'https://uri.amap.com');assert.equal(u.pathname,'/navigation');
 assert.equal(u.searchParams.get('to'),'116.403714,39.910226');
 assert.equal(u.searchParams.get('coordinate'),'gaode');assert.ok(!u.href.includes('private'));
});

test('single markers use provider coordinates without sending private fields',()=>{
 const p={id:'private-id',name:'private-name',notes:'private-notes',lat:39.908823,lng:116.39747};
 const amap=new URL(amapMarkersUrl([p])),baidu=new URL(baiduMarkerUrl(p));
 assert.equal(amap.origin+amap.pathname,'https://uri.amap.com/marker');
 assert.deepEqual(Object.fromEntries(amap.searchParams),{
  markers:'116.403714,39.910226,地点1',src:'camping-map'
 });
 assert.equal(baidu.origin+baidu.pathname,'https://api.map.baidu.com/marker');
 assert.equal(baidu.searchParams.get('location'),'39.908823,116.39747');
 assert.equal(baidu.searchParams.get('coord_type'),'wgs84');
 assert.ok(!baidu.href.includes('private'));
 const google=new URL(googleMarkerUrl(p));
 assert.equal(google.origin+google.pathname,'https://www.google.com/maps/search/');
 assert.deepEqual(Object.fromEntries(google.searchParams),{api:'1',query:'39.908823,116.39747'});
 assert.equal(amapMarkersUrl([{...p,lng:Infinity}]),null);
});

test('AMap multi-marker URLs use one GCJ conversion and numbered labels, in selection order',()=>{
 const first={id:'private-id',name:'private-name',notes:'private-notes',lat:39.908823,lng:116.39747};
 const second={lat:30,lng:120,name:'合成地点,|&'};
 const u=new URL(amapMarkersUrl([first,second]));
 assert.equal(u.origin+u.pathname,'https://uri.amap.com/marker');
 assert.deepEqual(Object.fromEntries(u.searchParams),{
  markers:'116.403714,39.910226,地点1|120.004660,29.997534,地点2',src:'camping-map'
 });
 assert.deepEqual([first.lng,first.lat],[116.39747,39.908823]);
 const ten=Array.from({length:10},(_,i)=>({lat:30,lng:111+i}));
 const markers=new URL(amapMarkersUrl(ten)).searchParams.get('markers').split('|');
 assert.equal(markers.length,10);
 assert.equal(markers[9],'120.004660,29.997534,地点10');
 for(const invalid of [[],[...ten,first],[first,{lat:91,lng:110}],[first,null]])
  assert.equal(amapMarkersUrl(invalid),null);
});

import {makePlaceId} from '../src/data.js';
test('WebView without randomUUID uses secure random bytes, never a weak ID',()=>{
 assert.equal(makePlaceId({getRandomValues:bytes=>bytes.fill(255)}),'ffffffff-ffff-4fff-bfff-ffffffffffff');
 assert.throws(()=>makePlaceId({}),/WebView/);
});

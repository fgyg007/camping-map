import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Capacitor} from '@capacitor/core';

// Exercise the real plugin proxy against a synthetic Android bridge. Capacitor
// reads native method names once when the plugin module is first imported.
const methods=['checkPermissions','requestPermissions','getCurrentPosition'];
Capacitor.PluginHeaders=[{name:'Geolocation',methods:methods.map(name=>({name,rtype:'promise'}))}];
const {distanceMeters,formatDistance,nearbyPlaces,locateOnce}=await import('../src/location.js');
const coords={latitude:30.123456,longitude:120.654321,accuracy:8,altitude:111};
const point={lat:coords.latitude,lng:coords.longitude,accuracy:8};

function mockProperty(t,target,key,value){
 const previous=Object.getOwnPropertyDescriptor(target,key);
 Object.defineProperty(target,key,{value,configurable:true});
 t.after(()=>{if(previous)Object.defineProperty(target,key,previous);else delete target[key];});
}

function mockAndroid(t,respond){
 const calls=[];
 mockProperty(t,globalThis,'androidBridge',{});
 mockProperty(t,Capacitor,'nativePromise',async(plugin,method,args)=>{
  assert.equal(plugin,'Geolocation');
  calls.push(method);
  return respond(method,args);
 });
 return calls;
}

test('great-circle metres cover the equator, antimeridian, poles and invalid coordinates',()=>{
 const origin={lat:0,lng:0};
 assert.equal(distanceMeters(origin,origin),0);
 assert.ok(Math.abs(distanceMeters(origin,{lat:1,lng:0})-111195)<1);
 assert.ok(Math.abs(distanceMeters({lat:0,lng:179.99},{lat:0,lng:-179.99})-2224)<1);
 assert.ok(distanceMeters({lat:90,lng:6},{lat:90,lng:179})<1e-8);
 assert.ok(Math.abs(distanceMeters(origin,{lat:0,lng:180})-20015087)<1);
 for(const invalid of [null,{lat:91,lng:0},{lat:10,lng:181},{lat:'0',lng:0},{lat:0,lng:NaN}]){
  assert.ok(Number.isNaN(distanceMeters(invalid,origin)));
 }
});

test('nearby results include boundary points, preserve ties and never modify place records',()=>{
 const here={id:'here',lat:0,lng:0},east={id:'east',lat:0,lng:0.1},west={id:'west',lat:0,lng:-0.1};
 const farther={id:'farther',lat:0,lng:0.25};
 const input=Object.freeze([farther,east,west,here,{lat:null,lng:0}].map(Object.freeze));
 const edge=distanceMeters(here,east)/1000;
 assert.deepEqual(nearbyPlaces(input,here,0),[here]);
 assert.deepEqual(nearbyPlaces(input,here,edge-0.001),[here]);
 const result=nearbyPlaces(input,here,edge);
 assert.deepEqual(result,[here,east,west]);
 assert.equal(result[1],east);
 assert.deepEqual(nearbyPlaces(input,here,50),[here,east,west,farther]);
 for(const invalid of [null,-1,Infinity,NaN])assert.deepEqual(nearbyPlaces(input,here,invalid),[]);
 assert.deepEqual(nearbyPlaces(input,null,5),[]);
 assert.deepEqual([0,15.6,999.9,1000,1234.56,-1,NaN].map(formatDistance),['0 米','16 米','1 公里','1 公里','1.2 公里','—','—']);
});

test('browser requests one uncached position and keeps only the WGS-84 coordinates and accuracy',async t=>{
 let calls=0;
 mockProperty(t,navigator,'geolocation',{getCurrentPosition(resolve,reject,options){
  calls++;
  assert.equal(options.enableHighAccuracy,true);
  assert.equal(options.maximumAge,0);
  assert.ok(options.timeout>0&&Number.isFinite(options.timeout));
  resolve({coords});
 }});
 assert.deepEqual(await locateOnce(),point);
 assert.equal(calls,1);
});

test('browser explains permission, timeout, missing API, invalid result and insecure context',async t=>{
 const geo={};
 mockProperty(t,navigator,'geolocation',geo);
 await assert.rejects(locateOnce(),/不支持定位/);
 for(const [code,message] of [[1,/权限/],[2,/暂时无法定位/],[3,/超时/]]){
  geo.getCurrentPosition=(_,reject)=>reject({code});
  await assert.rejects(locateOnce(),message);
 }
 for(const invalid of [{latitude:NaN},{longitude:181},{accuracy:null},{accuracy:-1}]){
  geo.getCurrentPosition=resolve=>resolve({coords:{...coords,...invalid}});
  await assert.rejects(locateOnce(),/结果无效/);
 }
 Object.defineProperty(navigator,'geolocation',{get(){throw new DOMException('blocked','SecurityError');}});
 await assert.rejects(locateOnce(),/权限/);
 mockProperty(t,globalThis,'isSecureContext',false);
 await assert.rejects(locateOnce(),/HTTPS/);
});

test('Android accepts approximate permission without a second precise permission prompt',async t=>{
 let granted=false;
 const calls=mockAndroid(t,(method,args)=>{
  if(method==='checkPermissions'&&!granted)return {location:'prompt',coarseLocation:'prompt'};
  if(method==='requestPermissions'){
   assert.deepEqual(args.permissions,['location']);
   granted=true;
  }
  if(method==='getCurrentPosition'){
   assert.equal(args.enableHighAccuracy,false);
   assert.equal(args.enableLocationFallback,true);
   assert.equal(args.maximumAge,0);
   return {coords:{...coords,accuracy:2000}};
  }
  return {location:'denied',coarseLocation:'granted'};
 });
 for(let i=0;i<2;i++)assert.deepEqual(await locateOnce(),{...point,accuracy:2000});
 assert.deepEqual(calls,[...methods,'checkPermissions','getCurrentPosition']);
});

test('Android requests high accuracy only with precise permission and handles native errors',async t=>{
 let errorCode;
 const calls=mockAndroid(t,(method,args)=>{
  if(errorCode)throw {code:errorCode};
  if(method==='checkPermissions')return {location:'granted',coarseLocation:'granted'};
  assert.equal(args.enableHighAccuracy,true);
  assert.equal(args.enableLocationFallback,true);
  return {coords};
 });
 assert.deepEqual(await locateOnce(),point);
 assert.deepEqual(calls,['checkPermissions','getCurrentPosition']);
 for(const [code,message] of [['0003',/权限/],['0007',/开启/],['0010',/超时/],['0015',/暂时无法定位/]]){
  errorCode='OS-PLUG-GLOC-'+code;
  await assert.rejects(locateOnce(),message);
 }
});

test('Android refusal never triggers a location read or an automatic web retry',async t=>{
 let state='prompt';
 const calls=mockAndroid(t,method=>{
  if(method==='requestPermissions')state='denied';
  return {location:state,coarseLocation:state};
 });
 for(let i=0;i<2;i++)await assert.rejects(locateOnce(),/权限/);
 assert.deepEqual(calls,['checkPermissions','requestPermissions','checkPermissions']);
});

test('Android includes the Capacitor plugin and foreground permissions, with optional GPS',()=>{
 const read=path=>readFileSync(new URL('../android/'+path,import.meta.url),'utf8');
 const manifest=read('app/src/main/AndroidManifest.xml');
 for(const name of ['COARSE','FINE'])assert.ok(manifest.includes('android.permission.ACCESS_'+name+'_LOCATION'));
 assert.doesNotMatch(manifest,/BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION/);
 for(const name of ['gps','network'])assert.ok(manifest.includes('android.hardware.location.'+name+'" android:required="false"'));
 assert.ok(read('app/capacitor.build.gradle').includes("implementation project(':capacitor-geolocation')"));
 assert.ok(read('capacitor.settings.gradle').includes('@capacitor/geolocation/android'));
});

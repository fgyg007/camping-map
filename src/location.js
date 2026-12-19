import {Capacitor} from '@capacitor/core';
import {Geolocation} from '@capacitor/geolocation';
import {isWgsPoint} from './distance.js';
export {distanceMeters,formatDistance,nearbyPlaces} from './distance.js';

const options={maximumAge:0,timeout:20000,enableHighAccuracy:true};
const denied='未获得定位权限，请在系统或浏览器设置中允许访问位置。';
function locationFailure(error){
 const code=error?.code;
 if(code===1||code==='OS-PLUG-GLOC-0003'||error?.name==='NotAllowedError'||error?.name==='SecurityError')
  throw Error(denied);
 if(code===3||code==='OS-PLUG-GLOC-0010'||error?.name==='TimeoutError')
  throw Error('定位超时，请到开阔处重试。');
 if(['OS-PLUG-GLOC-0007','OS-PLUG-GLOC-0009','OS-PLUG-GLOC-0016','OS-PLUG-GLOC-0017'].includes(code))
  throw Error('请检查系统定位服务是否已开启，再试一次。');
 throw Error('暂时无法定位，请检查定位服务和信号后重试。');
}

const allowed=status=>status?.location==='granted'||status?.coarseLocation==='granted';
async function androidPosition(){
 let status=await Geolocation.checkPermissions().catch(locationFailure);
 // Capacitor's location alias requests coarse and fine together on Android.
 if(!allowed(status)&&['prompt','prompt-with-rationale'].includes(status?.coarseLocation??status?.location)){
  status=await Geolocation.requestPermissions({permissions:['location']}).catch(locationFailure);
 }
 if(!allowed(status))throw Error(denied);
 return Geolocation.getCurrentPosition({
  ...options,enableHighAccuracy:status.location==='granted',enableLocationFallback:true
 }).catch(locationFailure);
}

function browserPosition(){
 if(globalThis.isSecureContext===false)throw Error('浏览器定位需要安全连接，请使用 HTTPS 打开野泊。');
 let geo;
 try{geo=globalThis.navigator?.geolocation;}catch(error){locationFailure(error);}
 if(!geo?.getCurrentPosition)throw Error('当前浏览器不支持定位，请换用支持定位的浏览器。');
 return new Promise((resolve,reject)=>geo.getCurrentPosition(resolve,reject,options)).catch(locationFailure);
}

// Start only from an explicit user action. Keep the reported accuracy in metres.
export async function locateOnce(){
 const position=await (Capacitor.getPlatform()==='android'?androidPosition():browserPosition());
 const {latitude:lat,longitude:lng,accuracy}=position?.coords??{};
 if(!isWgsPoint({lat,lng})||!Number.isFinite(accuracy)||accuracy<0)throw Error('定位结果无效，请重新定位。');
 return {lat,lng,accuracy};
}

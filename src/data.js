import {validatePhotos} from './photos.js';
import {validateVehicle} from './vehicle.js';
import {validateVisitReports} from './place-visits.js';
export const categories = ['湖畔','山野','海边','服务区','其他'];
export const statuses = ['待核实','开放','关闭'];
export const facilities = ['厕所','水源','供电','垃圾点'];
export const PLACE_REVIEW_MAX = 280;
export const samples = [
 {id:'demo-1',name:'湖畔的一个清晨',lat:30.22,lng:120.10,category:'湖畔',status:'待核实',notes:'演示地点，展示湖畔营地的记录方式。位置、设施和通行情况均未实测，请勿据此出行。',facilities:['厕所','水源'],favorite:false,demo:true,verifiedAt:''},
 {id:'demo-2',name:'山间松林停车点',lat:30.57,lng:119.91,category:'山野',status:'待核实',notes:'演示地点。可记录入口路况、驻车环境和限高信息，出行前请自行核实。',facilities:[],favorite:true,demo:true,verifiedAt:''},
 {id:'demo-3',name:'沿途休息的一站',lat:30.38,lng:120.38,category:'服务区',status:'待核实',notes:'演示地点，不代表真实服务区或允许过夜的位置。',facilities:['厕所'],favorite:false,demo:true,verifiedAt:''}
];
export function makePlaceId(source=globalThis.crypto){
 if(typeof source?.randomUUID==='function')return source.randomUUID();
 if(typeof source?.getRandomValues!=='function')throw Error('当前系统 WebView 不支持生成地点编号，请更新 Android System WebView 后重试。');
 const bytes=source.getRandomValues(new Uint8Array(16));
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export function validatePlace(p,{requireId=false}={}) {
 if(!p || typeof p.name!=='string' || !p.name.trim() || p.name.length>80) throw Error('请填写 1–80 字的地点名称');
 if((requireId||p.id!==undefined)&&(typeof p.id!=='string'||!p.id.trim()))throw Error('地点 ID 必须是非空字符串');
 if(p.lat==='' || p.lng==='' || p.lat==null || p.lng==null || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lng)) || Math.abs(Number(p.lat))>90 || Math.abs(Number(p.lng))>180) throw Error('请输入有效的 WGS-84 纬度（-90～90）与经度（-180～180）');
 if(!categories.includes(p.category)||!statuses.includes(p.status)) throw Error('地点分类或状态无效');
 if(!Array.isArray(p.facilities)||p.facilities.some(x=>!facilities.includes(x))) throw Error('设施信息无效');
 if(p.notes!=null && (typeof p.notes!=='string'||p.notes.length>2000)) throw Error('备注最多 2000 字');
 if(p.rating!=null&&p.rating!==''&&(!Number.isInteger(p.rating)||p.rating<1||p.rating>5))throw Error('我的评分应为 1–5 分，或留空');
 if(p.review!=null&&(typeof p.review!=='string'||p.review.length>PLACE_REVIEW_MAX))throw Error(`我的短评最多 ${PLACE_REVIEW_MAX} 字`);
 let createdAt;
 if(p.createdAt!=null&&p.createdAt!==''){
  if(typeof p.createdAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(p.createdAt))throw Error('添加日期格式无效');
  const date=new Date(p.createdAt),expected=p.createdAt.length===20?p.createdAt.replace('Z','.000Z'):p.createdAt;
  if(!Number.isFinite(date.valueOf())||date.toISOString()!==expected)throw Error('添加日期无效');
  createdAt=expected;
 }
 if(p.heightLimit!=='' && p.heightLimit!=null && (!Number.isFinite(Number(p.heightLimit))||Number(p.heightLimit)<=0||Number(p.heightLimit)>10)) throw Error('限高应大于 0 且不超过 10 米');
 if(p.verifiedAt && !/^\d{4}-\d{2}-\d{2}$/.test(p.verifiedAt)) throw Error('核实日期格式无效');
 const photos=validatePhotos(p.photos);
 const visitReports=validateVisitReports(p.visitReports);
 const review=p.review?.trim();
 return {id:typeof p.id==='string'?p.id:makePlaceId(),name:p.name.trim(),lat:Number(p.lat),lng:Number(p.lng),category:p.category,status:p.status,facilities:[...p.facilities],notes:p.notes||'',heightLimit:p.heightLimit ? Number(p.heightLimit):'',verifiedAt:p.verifiedAt||'',favorite:p.favorite===true,demo:p.demo===true,...(photos.length?{photos}:{}),...(p.rating?{rating:p.rating}:{}),...(review?{review}:{}),...(createdAt?{createdAt}:{}),...(visitReports.length?{visitReports}:{})};
}
export function parseVisitDocumentShape(text){
 return validateDocumentShape(JSON.parse(text));
}
function validateDocumentShape(data){
 if(![1,2].includes(data?.version)||!Array.isArray(data.places)||data.places.length>5000)throw Error('备份格式不正确、版本不支持或超过 5000 个地点');
 if(data.version===1&&(data.places.some(p=>p!=null&&Object.hasOwn(p,'visitReports'))||
  (data.vehicle?.clearanceMm!=null&&data.vehicle.clearanceMm!=='')))throw Error('含实测或离地间隙的地点文件需要使用版本 2');
 return data;
}
// Stream complete records as one portable JSON document. Shared photos may
// expand to many times the local index size when embedded in each place.
export function* backupParts(places,vehicle){
 const rich=places.some(p=>p.visitReports?.length)||!!vehicle?.clearanceMm;
 yield '{"version":'+(rich?2:1)+',"places":[\n';
 for(const [i,p] of places.entries()){
  if(i)yield ',\n';
  if(rich)yield JSON.stringify(p);
  else{
   const {visitReports,...rest}=p;
   yield JSON.stringify(rest);
  }
 }
 yield '\n]'+(vehicle?',"vehicle":'+JSON.stringify(vehicle):'')+'}';
}
export function serializeBackupDocument(places,vehicle){
 return [...backupParts(places,vehicle)].join('');
}
export function parseBackupDocument(text) {
 return validateBackupDocument(JSON.parse(text));
}
export function validateBackupDocument(data){
 validateDocumentShape(data);
 const places=data.places.map(p=>validatePlace(p,{requireId:true}));
 if(new Set(places.map(p=>p.id)).size!==places.length) throw Error('备份中存在重复 ID');
 return {places,vehicle:validateVehicle(data.vehicle)};
}
export function parseBackup(text){return parseBackupDocument(text).places;}
export function navigationUrl(p) {return 'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',destination:`${p.lat},${p.lng}`,travelmode:'driving'});}

export function googleMarkerUrl({lat,lng}){
 return 'https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:`${lat},${lng}`});
}

export function baiduMarkerUrl(p){return 'https://api.map.baidu.com/marker?'+new URLSearchParams({location:`${p.lat},${p.lng}`,coord_type:'wgs84',title:'野泊营地',content:'已保存的营地坐标',output:'html',src:'webapp.jlmac.campingmap'});}

export function baiduCandidateMarkerUrl({lat,lng}){
 return 'https://api.map.baidu.com/marker?'+new URLSearchParams({
  location:`${lat.toFixed(6)},${lng.toFixed(6)}`,
  coord_type:'bd09ll',title:'野泊待核对候选点',content:'来自分享链接的地图画面中心',
  output:'html',src:'webapp.jlmac.campingmap'
 });
}

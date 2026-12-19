import {validateBackupDocument,serializeBackupDocument,samples,validatePlace} from './data.js';
import {openPhotoStore,unpackIndex,stagePhotos,discardPhotos,publishWithoutLocks} from './photo-store.js';
export const LIBRARY_KEY='camping-map-v1';
const conflict='其他窗口已修改相同的记录。此次未覆盖，请保留草稿并重新打开最新记录。';
const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);

const exclusive=run=>globalThis.navigator?.locks?.request?navigator.locks.request(LIBRARY_KEY,run):run();
const hasPhotos=places=>places.some(p=>p.photos?.length||p.visitReports?.some(r=>r.photos?.length));

async function decode(raw){
 if(raw===null)return {places:samples.map(p=>validatePlace(p)),vehicle:null};
 const index=JSON.parse(raw);
 if(index.version===3)return unpackIndex(index);
 return validateBackupDocument(index);
}

export async function loadLibrary(){
 try{
  return await exclusive(async()=>{
   const raw=localStorage.getItem(LIBRARY_KEY);
   const data=await decode(raw);
   const snapshot={...data,raw,error:'',mode:'indexeddb'};
   if(data.missingPhotos)return {...snapshot,error:data.missingPhotos+' 张本机照片暂时无法读取，已暂停保存以保护原记录。请刷新重试，导出时只包含可读取的照片。'};
   try{
    await openPhotoStore();
    if(!data.photoKeys&&hasPhotos(data.places)){
     // Upgrade v1/v2 only after every JPEG has been verified in IndexedDB.
     const converted=await persist(raw,data,new Map(),'indexeddb');
     if(converted.error)throw Error(converted.error);
     return converted;
    }
    return snapshot;
   }catch{
    if(data.photoKeys)throw Error('照片库暂时不可用');
    return {...snapshot,mode:'legacy'};
   }
  });
 }catch{
  return {places:[],vehicle:null,error:'本机数据无法读取。为保护原记录，暂不覆盖。请先导出原始数据，再刷新重试。',mode:'legacy'};
 }
}

// A stale form may only change records that still match its original version.
// Apply those changes to the latest library, respecting removals in both tabs.
export function mergeLibrary(base,proposal,live,protectedIds=[]){
 const original=new Map(base.places.map(p=>[p.id,p]));
 const requested=new Map(proposal.places.map(p=>[p.id,p]));
 const result=new Map(live.places.map(p=>[p.id,p]));
 for(const id of protectedIds){
  const originalPlace=original.get(id),current=result.get(id);
  if(!current||current.rating!==originalPlace?.rating||current.review!==originalPlace?.review)return null;
 }
 for(const [id,before] of original){
  const after=requested.get(id);
  if(equal(before,after))continue;
  const current=result.get(id);
  if(!equal(current,before)&&!equal(current,after))return null;
  if(after)result.set(id,after);
  else result.delete(id);
 }
 const additions=[];
 for(const [id,place] of requested){
  if(original.has(id))continue;
  if(!result.has(id))additions.push(place);
  else if(!equal(result.get(id),place))return null;
 }
 const vehicleChanged=!equal(base.vehicle,proposal.vehicle);
 if(vehicleChanged&&!equal(live.vehicle,base.vehicle)&&!equal(live.vehicle,proposal.vehicle))return null;
 return {places:[...additions,...result.values()],vehicle:vehicleChanged?proposal.vehicle:live.vehicle};
}

async function persist(raw,next,previous=new Map(),mode){
 const split=mode==='indexeddb'&&hasPhotos(next.places);
 const staged=split?await stagePhotos(next,previous):{
  raw:serializeBackupDocument(next.places,next.vehicle),photoKeys:new Map(),added:new Set()
 };
 let written=false;
 function publish(){
  if(localStorage.getItem(LIBRARY_KEY)!==raw)return;
  localStorage.setItem(LIBRARY_KEY,staged.raw);
  written=true;
 }
 try{
  if(mode==='indexeddb'&&!globalThis.navigator?.locks?.request)await publishWithoutLocks(publish);
  else publish();
  if(!written||localStorage.getItem(LIBRARY_KEY)!==staged.raw)return {error:conflict};
 }finally{
  if(!written)await discardPhotos(staged.added);
 }
 // Remove only superseded keys, never clear the database or another tab's staged photos.
 const removed=new Set([...previous].filter(([photo])=>!staged.photoKeys.has(photo)).map(([,key])=>key));
 await discardPhotos(removed);
 return {places:next.places,vehicle:next.vehicle,raw:staged.raw,photoKeys:staged.photoKeys,mode,error:''};
}

export async function commitLibrary(base,proposal,protectedIds){
 async function write(){
  const raw=localStorage.getItem(LIBRARY_KEY);
  let next=proposal,previous=base.photoKeys;
  if(raw!==base.raw){
   if(raw===null)return {error:conflict};
   let current;
   try{current=await decode(raw);}catch{return {error:'其他窗口的数据无法读取，未覆盖原记录。'};}
   if(current.missingPhotos)return {error:'本机照片缺失，未覆盖原记录。'};
   previous=current.photoKeys;
   next=mergeLibrary(base,proposal,current,protectedIds);
   if(!next)return {error:conflict};
  }
  if(next.places.length>5000)return {error:'地点数量不能超过 5000 个，请先导出备份。'};
  return persist(raw,next,previous,previous?.size?'indexeddb':base.mode);
 }
 if(base.error)return {error:'请先导出原始数据，解决读取错误后重试。'};
 try{
  return await exclusive(write);
 }catch{
  return {error:'未确认保存成功：设备存储不可用或空间不足。请先导出备份，再整理照片。'};
 }
}

export function matchesSearch(place,query){
 if(!query)return true;
 const matches=value=>typeof value==='string'&&value.toLowerCase().includes(query);
 return [place.name,place.notes,place.category,place.status,place.review,...place.facilities].some(matches)||
  !!place.visitReports?.some(v=>[v.approach,v.conditions,v.outcome,v.notes,v.vehicle?.model].some(matches));
}

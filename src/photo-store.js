import {makePlaceId,validateBackupDocument} from './data.js';
import {validatePhotos,MAX_PHOTO_BYTES,MAX_PLACE_PHOTOS} from './photos.js';

// The local index contains immutable photo keys, never user-controlled URLs.
// Export/import still uses portable v1/v2 documents with inline JPEGs.
const DB='yebo-photo-library';
const STORE='jpeg';
const PREFIX='data:image/jpeg;base64,';
let opening;

export function openPhotoStore(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB,1);
  let settled=false;
  const fail=()=>{settled=true;clearTimeout(timer);reject(new Error('照片库暂时不可用'));};
  const timer=setTimeout(fail,6000);
  request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
  request.onerror=request.onblocked=fail;
  request.onsuccess=()=>{
   clearTimeout(timer);
   const db=request.result;
   if(settled){db.close();return;}
   db.onversionchange=()=>{db.close();opening=null;};
   db.onclose=()=>{opening=null;};
   resolve(db);
  };
 }).catch(error=>{opening=null;throw error;});
 return opening;
}

async function transaction(mode,run){
 const db=await openPhotoStore();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,mode);
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(tx.error||new Error('照片未保存'));
  try{run(tx.objectStore(STORE));}
  catch(error){tx.abort();reject(error);}
 });
}

function bytesOf(photo){
 const binary=atob(photo.slice(PREFIX.length));
 const bytes=new Uint8Array(binary.length);
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
 return bytes;
}
function dataUrl(bytes){
 let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return PREFIX+btoa(binary);
}

function transform(places,visit){
 return places.map(place=>{
  const copy=visit(place);
  if(place.visitReports)copy.visitReports=place.visitReports.map(visit);
  return copy;
 });
}

async function readPhotos(keys){
 const results=new Map();
 if(keys.size)await transaction('readonly',store=>{
  for(const key of keys){
   const request=store.get(key);
   request.onsuccess=()=>{
    const bytes=request.result;
    if(!(bytes instanceof Uint8Array)||bytes.length>MAX_PHOTO_BYTES)return;
    try{
     const url=dataUrl(bytes);
     validatePhotos([url]);
     results.set(key,url);
    }catch{/* One damaged JPEG must not hide the rest of the library. */}
   };
  }
 });
 return results;
}

export async function unpackIndex(index){
 const keys=new Set();
 for(const place of index.places){
  for(const item of [place,...(place.visitReports||[])]){
   if(item.photos!==undefined||item.photoIds!==undefined&&(!Array.isArray(item.photoIds)||item.photoIds.length>MAX_PLACE_PHOTOS))throw Error('照片索引异常');
   for(const key of item.photoIds||[]){
    if(typeof key!=='string'||!key)throw Error('照片编号异常');
    keys.add(key);
   }
  }
 }
 // If storage is blocked, keep text visible and allow recovery of readable data.
 const photos=await readPhotos(keys).catch(()=>new Map());
 const places=transform(index.places,({photoIds,...item})=>{
  if(photoIds?.length)item.photos=photoIds.map(key=>photos.get(key)).filter(Boolean);
  return item;
 });
 const data=validateBackupDocument({version:2,places,vehicle:index.vehicle});
 const photoKeys=new Map([...photos].map(([key,url])=>[url,key]));
 return {...data,photoKeys,missingPhotos:keys.size-photos.size};
}

// Write new bytes first. A failed write, read-back, or localStorage update
// must leave the old index and every photo it pointed to intact.
export async function stagePhotos(data,previous=new Map()){
 // The user or browser may have cleared IndexedDB while this tab was open.
 // Rebuild missing entries from the loaded photos instead of publishing broken links.
 let available;
 if(previous.size)await transaction('readonly',store=>{
  const request=store.getAllKeys();
  request.onsuccess=()=>{available=new Set(request.result);};
 });
 const photoKeys=new Map(),incoming=new Map();
 const places=transform(data.places,({photos,...item})=>{
  if(photos?.length)item.photoIds=photos.map(photo=>{
   let key=photoKeys.get(photo);
   if(!key){
    key=previous.get(photo);
    if(!key||!available.has(key)){
     key=makePlaceId();
     incoming.set(key,photo);
    }
    photoKeys.set(photo,key);
   }
   return key;
  });
  return item;
 });
 const raw=JSON.stringify({version:3,places,vehicle:data.vehicle});
 const added=new Set(incoming.keys());
 if(added.size){
  await transaction('readwrite',store=>{
   for(const [key,url] of incoming)store.add(bytesOf(url),key);
  });
  try{
   const saved=await readPhotos(added);
   for(const [key,url] of incoming)if(saved.get(key)!==url)throw Error('照片写入校验失败');
  }catch(error){await discardPhotos(added);throw error;}
 }
 return {raw,photoKeys,added};
}

export async function discardPhotos(keys){
 if(!keys.size)return;
 try{
  await transaction('readwrite',store=>{for(const key of keys)store.delete(key);});
 }catch{
  // A cleanup error must not turn a committed save into a failed save.
 }
}

// Older WebViews without Web Locks can still serialize the final synchronous
// compare-and-publish step across tabs using the photo store transaction queue.
export async function publishWithoutLocks(publish){
 let error;
 await transaction('readwrite',store=>{
  store.getKey('publish').onsuccess=()=>{
   try{publish();}catch(e){error=e;}
  };
 });
 if(error)throw error;
}

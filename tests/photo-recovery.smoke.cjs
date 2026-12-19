const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');

module.exports=async function photoRecoverySmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext({...device,serviceWorkers:'block',acceptDownloads:true});
 try{
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const photos=await page.evaluate(()=>['red','blue'].map(color=>{
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   ctx.fillStyle=color;ctx.fillRect(0,0,120,60);
   return canvas.toDataURL('image/jpeg');
  }));
  const original=JSON.stringify({version:1,places:photos.map((photo,i)=>({
   name:'合成恢复'+i,id:'a'+i,lat:32+i,lng:111,category:'其他',status:'待核实',facilities:[],photos:[photo]
  }))});
  await page.addInitScript(raw=>{
   const key='camping-map-v1';
   Object.defineProperty(navigator,'locks',{value:undefined});
   if(!localStorage.getItem(key)){
    localStorage.setItem(key,raw);
    // Simulate running out of index space after the JPEG writes succeeded.
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
     if(k===key)throw new DOMException('Synthetic quota','QuotaExceededError');
     return original.call(this,k,v);
    };
   }
   if(sessionStorage.getItem('blockPhotos'))Object.defineProperty(window,'indexedDB',{value:undefined});
  },original);
  const button=name=>page.getByRole('button',{name,exact:true});
  const raw=()=>page.evaluate(()=>localStorage.getItem('camping-map-v1'));
  const dbKeys=(action,key)=>page.evaluate(({action,key})=>new Promise((resolve,reject)=>{
   const request=indexedDB.open('yebo-photo-library');
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{
    const db=request.result,tx=db.transaction('jpeg','readwrite'),store=tx.objectStore('jpeg');
    if(action==='remove')store.delete(key);
    if(action==='damage')store.put(new Uint8Array([1,2,3]),key);
    const list=store.getAllKeys();
    tx.oncomplete=()=>{db.close();resolve(list.result);};
    tx.onabort=()=>reject(tx.error);
   };
  }),{action,key});
  await page.goto(origin);
  await button('照片空间').click();
  await page.getByText(/照片和地点记录共用/).waitFor();
  assert.equal(await raw(),original);
  assert.deepEqual(await dbKeys(),[],'staged photos should be rolled back');

  await page.evaluate(()=>sessionStorage.setItem('blockPhotos','1'));
  await page.reload();
  await button('照片空间').click();
  await page.getByText(/照片和地点记录共用/).waitFor();
  assert.equal(await raw(),original);
  await page.evaluate(()=>sessionStorage.removeItem('blockPhotos'));
  await page.reload();
  await button('收藏合成恢复0').waitFor();
  const index=JSON.parse(await raw());
  assert.equal(index.version,3);
  assert.equal((await dbKeys()).length,2);
  // An active tab still has the original photo in memory and can repair a missing key.
  await dbKeys('remove',index.places[0].photoIds[0]);
  await button('收藏合成恢复1').click();
  await button('取消收藏合成恢复1').waitFor();
  const repaired=await raw();
  assert.equal((await dbKeys()).length,2);
  await page.reload();
  await button('取消收藏合成恢复1').waitFor();
  assert.equal(await page.locator('.cards img').count(),2);

  // A cold start with a damaged JPEG must preserve readable records without changing the index.
  await dbKeys('damage',JSON.parse(repaired).places[0].photoIds[0]);
  await page.reload();
  await page.getByRole('alert').filter({hasText:'1 张本机照片'}).waitFor();
  assert.equal(await page.locator('.cards article').count(),2);
  await button('收藏合成恢复0').click();
  await page.getByRole('status').filter({hasText:'读取错误'}).waitFor();
  assert.equal(await raw(),repaired);
  const [download]=await Promise.all([page.waitForEvent('download'),button('导出可读数据').click()]);
  const data=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(data.version,1);
  assert.equal(data.places.length,2);
  assert.deepEqual(data.places[1].photos,[photos[1]]);
  assert.equal(data.places[0].photoIds,undefined);
  assert.equal(await page.evaluate(()=>localStorage.getItem('yebo-last-backup')),null);

  await page.evaluate(()=>sessionStorage.setItem('blockPhotos','1'));
  await page.reload();
  await page.getByRole('alert').filter({hasText:'2 张本机照片'}).waitFor();
  assert.equal(await page.locator('.cards article').count(),2);
  assert.equal(await raw(),repaired);
  assert.deepEqual(errors,[]);
  console.log('Photo recovery: fallback, rollback, key repair, partial read-only export and no Web Locks passed.');
 }finally{await context.close();}
};

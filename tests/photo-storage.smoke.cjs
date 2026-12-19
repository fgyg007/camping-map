const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');

// Insert two legal JPEG comment segments before the image data. Each picture
// remains decodable, distinct, and just below the per-photo 90 KiB limit.
function largeBackup(photo){
 const prefix='data:image/jpeg;base64,';
 const jpeg=Buffer.from(photo.slice(prefix.length),'base64');
 const places=Array.from({length:16},(_,i)=>({
  id:'bulk-'+i,name:'合成相册 '+i,lat:30+i/100,lng:110,category:'其他',status:'待核实',facilities:[],
  photos:Array.from({length:3},(_,j)=>{
   const comment=Buffer.alloc(44004,65+i*3+j);
   comment.writeUInt16BE(0xfffe,0);
   comment.writeUInt16BE(comment.length-2,2);
   return prefix+Buffer.concat([jpeg.subarray(0,2),comment,comment,jpeg.subarray(2)]).toString('base64');
  }),
 }));
 const buffer=Buffer.from(JSON.stringify({version:1,places}));
 assert.ok(buffer.length>5*1024*1024);
 return {places,buffer};
}

// Read the real index and object store without copying large image buffers back to Node.
async function snapshot(page){
 return page.evaluate(async()=>{
  const raw=localStorage.getItem('camping-map-v1');
  const index=JSON.parse(raw);
  if(raw.includes('data:image/jpeg'))throw Error('JPEG still embedded in the local index');
  const entries=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('yebo-photo-library');
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{
    const db=request.result,rows=[];
    const tx=db.transaction('jpeg','readonly');
    const cursor=tx.objectStore('jpeg').openCursor();
    cursor.onsuccess=()=>{
     const item=cursor.result;
     if(item){rows.push([item.key,item.value.byteLength]);item.continue();}
    };
    tx.oncomplete=()=>{db.close();resolve(rows);};
    tx.onabort=()=>{db.close();reject(tx.error);};
   };
  });
  return {index,entries};
 });
}

async function verifyLargeRestore(page,photo){
 const {places,buffer}=largeBackup(photo);
 const chooser=page.waitForEvent('filechooser');
 await page.getByRole('button',{name:'恢复我的备份',exact:true}).click();
 await (await chooser).setFiles({name:'large-backup.json',mimeType:'application/json',buffer});
 const preview=page.getByRole('dialog',{name:'预览并确认导入'});
 await preview.getByText(/可新增 16 处/).waitFor();
 assert.equal((await snapshot(page)).entries.length,0,'preview must not persist photos');
 await preview.getByRole('button',{name:'确认导入'}).click();
 await preview.waitFor({state:'hidden'});
 await page.reload();
 await page.getByRole('heading',{name:places[0].name,exact:true}).waitFor();
 await page.locator('.cards article').filter({hasText:places[0].name}).locator('img').evaluate(img=>img.decode());
 const {index,entries}=await snapshot(page);
 assert.equal(index.version,3);
 assert.equal(entries.length,48);
 assert.ok(entries.every(([,size])=>size>88000&&size<=90*1024));
 const keys=places.flatMap(p=>index.places.find(q=>q.id===p.id).photoIds);
 assert.equal(keys.length,48);
 assert.deepEqual(new Set(keys),new Set(entries.map(([id])=>id)));
 await page.getByRole('button',{name:'照片空间',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'照片空间'});
 await panel.getByText(/共 48 张 · 营地 48 张 · 实测 0 张/).waitFor();
 assert.equal(await panel.getByRole('button',{name:/^打开地点/}).count(),16);
 const exported=await download(page,panel);
 for(const place of places){
  const restored=exported.places.find(p=>p.id===place.id);
  assert.equal(restored.photos.length,3);
  assert.ok(place.photos.every((url,i)=>restored.photos[i]===url),'JPEG changed in '+place.id);
 }
}

async function download(page,panel){
 const pending=page.waitForEvent('download');
 await panel.getByRole('button',{name:'导出完整备份'}).click();
 const file=await pending;
 const raw=await readFile(await file.path(),'utf8');
 assert.equal(raw.includes('"photoIds"'),false,'backup must be portable');
 return JSON.parse(raw);
}

module.exports=async function photoStorageSmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 for(const version of [1,2]){
  const context=await browser.newContext({...device,serviceWorkers:'block',acceptDownloads:true});
  try{
   const errors=[],external=[];
   await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(origin).origin)return route.continue();
    external.push(url.hostname);return route.abort();
   });
   const page=await context.newPage();
   page.on('pageerror',e=>errors.push(e.message));
   const [green,blue]=await page.evaluate(()=>['green','blue'].map(color=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=16;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle=color;ctx.fillRect(0,0,16,16);
    return canvas.toDataURL('image/jpeg');
   }));
   const camp={id:'legacy',name:'合成照片营地',lat:31,lng:110,category:'其他',status:'待核实',
    facilities:[],photos:[green],review:'合成点评',favorite:true};
   if(version===2)camp.visitReports=[{id:'report',source:'self',date:'2026-11-18',outcome:'到达营位',
    vehicle:{model:'合成车辆'},photos:[green,blue]}];
   await page.addInitScript(seed=>{
    if(!localStorage.getItem('camping-map-v1'))localStorage.setItem('camping-map-v1',JSON.stringify(seed));
   },{version,places:[camp]});
   const button=name=>page.getByRole('button',{name,exact:true});
   const panel=page.getByRole('dialog',{name:'照片空间'});
   await page.goto(origin);
   await button('照片空间').click();
   await panel.getByText(/独立保存在本机照片库/).waitFor();
   assert.equal(await page.locator('.photo-storage-dot').count(),1);
   const {index,entries}=await snapshot(page);
   assert.equal(index.version,3);
   assert.equal(entries.length,version===1?1:2);
   const [saved]=index.places;
   assert.equal(saved.photoIds.length,1);
   assert.equal(new Map(entries).get(saved.photoIds[0]),Buffer.from(green.split(',')[1],'base64').length);
   const backup=await download(page,panel);
   assert.equal(backup.version,version);
   assert.deepEqual(backup.places[0].photos,camp.photos);
   assert.equal(backup.places[0].review,camp.review);
   assert.equal(backup.places[0].favorite,true);
   await page.locator('.photo-storage-dot').waitFor({state:'detached'});
   if(version===2){
    const [trip]=saved.visitReports;
    assert.equal(trip.photoIds[0],saved.photoIds[0]);
    assert.notEqual(trip.photoIds[0],trip.photoIds[1]);
    assert.deepEqual(backup.places[0].visitReports[0].photos,[green,blue]);
    await panel.getByText(/共 3 张 · 营地 1 张 · 实测 2 张/).waitFor();
    await panel.getByText(/实际保存 2 张/).waitFor();
    await button('打开地点：'+camp.name).click();
    await page.getByRole('tab',{name:'照片'}).click();
    await button('查看营地照片 1').locator('img').evaluate(img=>img.decode());
    await page.getByRole('tab',{name:'概览'}).click();
    await button('编辑').click();
    await button('移除照片 1').click();
    await button('保存地点').click();
    await page.getByRole('dialog',{name:'编辑地点'}).waitFor({state:'hidden'});
    assert.deepEqual((await snapshot(page)).entries,entries,'report still references both JPEGs');
    await button('照片空间').click();
    await panel.getByText(/共 2 张 · 营地 0 张 · 实测 2 张/).waitFor();
    await button('打开地点：'+camp.name).click();
    await page.getByRole('tab',{name:'车友实测'}).click();
    await page.locator('.visit-summary').click();
    await button('编辑实测').click();
    await button('移除照片 1').click();
    await button('移除照片 1').click();
    await button('保存实测').click();
    await page.getByRole('dialog',{name:'编辑实测'}).waitFor({state:'hidden'});
    await button('关闭详情').click();
    const cleaned=await snapshot(page);
    assert.deepEqual(cleaned.entries,[],'the last reference should release the JPEGs');
    assert.equal(cleaned.index.places[0].visitReports.length,1);
    await verifyLargeRestore(page,green);
   }
   assert.deepEqual(errors,[]);
   assert.deepEqual(external,[]);
  }finally{await context.close();}
 }
 console.log('Photo storage: v1/v2 migration, shared JPEG cleanup, management and >5 MB backup round trip passed.');
};

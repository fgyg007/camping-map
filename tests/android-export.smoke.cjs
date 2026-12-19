const assert=require('node:assert/strict');

module.exports=async function androidExportSmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext({...device,serviceWorkers:'block'});
 try{
  await context.route('**/*',r=>new URL(r.request().url()).origin===new URL(origin).origin?r.continue():r.abort());
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const {validatePlace,serializeBackupDocument,parseBackupDocument}=await import('../src/data.js');
  const photo=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg'));
  const places=Array.from({length:14},(_,i)=>validatePlace({
   id:'android-'+i,name:'合成山谷营地'+i,lat:30.123456+i/100,lng:120.654321,
   category:'其他',status:'待核实',facilities:[],notes:'山风很轻🏕️',photos:[photo]
  }));
  // Pad each real JPEG with a legal comment so the last tent emoji straddles
  // the UTF-16 slice boundary. Android encodes each chunk separately.
  const limit=1024*1024,padding=()=>limit-1-serializeBackupDocument(places,null).lastIndexOf('🏕');
  const jpeg=Buffer.from(photo.split(',')[1],'base64');
  const comment=Buffer.alloc(Math.floor(padding()/((places.length-1)*4))*3,65);
  comment.writeUInt16BE(0xfffe,0);comment.writeUInt16BE(comment.length-2,2);
  for(const [i,place] of places.entries()){
   comment[4]=65+i;
   place.photos=['data:image/jpeg;base64,'+Buffer.concat([jpeg.subarray(0,2),comment,jpeg.subarray(2)]).toString('base64')];
  }
  places.at(-1).notes='林'.repeat(padding())+places.at(-1).notes;
  const seed=serializeBackupDocument(places,null);
  assert.equal(seed.lastIndexOf('🏕'),limit-1);
  await page.addInitScript(seed=>{
   localStorage.setItem('camping-map-v1',seed);
   window.androidBridge={};
   const calls=window.exportCalls=[];
   window.Capacitor={PluginHeaders:[
    {name:'MapShare',methods:[{name:'takePending',rtype:'promise'},{name:'addListener',rtype:'callback'}]},
    {name:'Filesystem',methods:[{name:'writeFile',rtype:'promise'},{name:'appendFile',rtype:'promise'}]},
    {name:'Share',methods:[{name:'share',rtype:'promise'}]}
   ],nativeCallback(){},async nativePromise(plugin,method,options){
    if(plugin==='MapShare')return {};
    calls.push({name:plugin+'.'+method,options});
    if(plugin==='Filesystem'){
     await new Promise(resolve=>setTimeout(resolve,0));
     calls.push({name:method+' complete'});
     if(method==='writeFile')return {uri:'file:///cache/'+options.path};
    }
    return {};
   }};
  },seed);
  await page.goto(origin);
  await page.getByRole('button',{name:'照片空间',exact:true}).click();
  await page.getByRole('button',{name:'导出完整备份',exact:true}).click();
  await page.waitForFunction(()=>window.exportCalls.some(c=>c.name==='Share.share'));
  const calls=await page.evaluate(()=>window.exportCalls);
  assert.deepEqual(calls.map(c=>c.name),['Filesystem.writeFile','writeFile complete','Filesystem.appendFile','appendFile complete','Share.share']);
  const chunks=[calls[0].options,calls[2].options];
  for(const part of chunks){
   assert.equal(part.path,'camping-map-backup.json');
   assert.equal(part.directory,'CACHE');assert.equal(part.encoding,'utf8');
   assert.ok(part.data.length>0&&part.data.length<=limit);
  }
  assert.equal(calls.at(-1).options.url,'file:///cache/'+chunks[0].path);
  const file=Buffer.concat(chunks.map(chunk=>Buffer.from(chunk.data,'utf8')));
  assert.ok(file.length>limit);
  assert.deepEqual(parseBackupDocument(file.toString('utf8')),{places,vehicle:null});
  assert.deepEqual(errors,[]);
  console.log('Android export: completed UTF-8 chunks before sharing, restored Chinese notes, coordinates and JPEGs.');
 }finally{await context.close();}
};

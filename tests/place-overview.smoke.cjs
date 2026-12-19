const assert=require('node:assert/strict');

// One synthetic east-west motorway half-way down a vector tile. No live tile
// downloads or third-party fixtures in CI.
async function testRoad(){
 const {PbfWriter}=await import('pbf');
 const tile=new PbfWriter();
 tile.writeMessage(3,(_,layer)=>{
  layer.writeVarintField(15,2);layer.writeStringField(1,'transportation');
  layer.writeVarintField(5,4096);layer.writeStringField(3,'class');
  layer.writeMessage(4,(_,v)=>v.writeStringField(1,'motorway'));
  layer.writeMessage(2,(_,feature)=>{
   feature.writePackedVarint(2,[0,0]);feature.writeVarintField(3,2);
   feature.writePackedVarint(4,[9,0,4096,10,8192,0]);
  });
 });
 return Buffer.from(tile.finish());
}

module.exports=async function placeOverviewSmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext(device);
 try{
  await context.addInitScript(()=>{
   window.androidBridge={};
   window.Capacitor={PluginHeaders:[{name:'MapShare',methods:[{name:'takePending',rtype:'promise'},{name:'addListener',rtype:'callback'}]}],
    nativeCallback(){},nativePromise(){return Promise.resolve({});}};
   const place=(id,name,lat,lng)=>({id,name,lat,lng,category:'其他',status:'待核实',facilities:[]});
   localStorage.setItem('camping-map-v1',JSON.stringify({version:1,places:[
    place('overview-a','合成单个图钉',30,120),place('overview-b','合成相同位置甲',31,122),
    place('overview-c','合成相同位置乙',31,122),place('overview-d','合成另一地点',28,119),
   ]}));
  });
  const page=await context.newPage(),pageErrors=[];
  let localReads=0,tileAttempts=0,alternateAttempts=0,mode='blocked',failedOnce=false;
  const road=await testRoad();
  const headers={'access-control-allow-origin':'*'};
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(route.request().resourceType()==='fetch'&&url.origin===origin&&/overview-map[^/]*[.]json$/.test(url.pathname))localReads++;
   if(url.hostname==='tile.openstreetmap.org'){
    tileAttempts++;
    if(mode==='partial'&&!failedOnce){failedOnce=true;return route.abort();}
    if(mode==='partial'||mode==='ok')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><path stroke="black" d="M0 0L256 256"/></svg>'});
    return route.abort();
   }
   if(url.hostname==='tiles.openfreemap.org'){
    alternateAttempts++;
    if(mode!=='fallback')return route.abort();
    if(url.pathname==='/planet')return route.fulfill({headers,json:{tiles:['https://tiles.openfreemap.org/planet/sample/{z}/{x}/{y}.pbf'],maxzoom:14}});
    return route.fulfill({headers,body:road,contentType:'application/x-protobuf'});
   }
   return url.origin===origin?route.continue():route.abort();
  });
  await page.goto(origin);
  await page.getByRole('textbox',{name:'搜索地点'}).fill('没有这样的地点');
  assert.equal(tileAttempts,0);
  await page.getByRole('button',{name:'地图总览',exact:true}).click();
  const overview=page.getByRole('region',{name:'地图总览'});
  const offline=overview.getByRole('button',{name:'离线简图',pressed:true});
  const localCanvas=overview.locator('.overview-offline canvas.leaflet-tile-loaded');
  await offline.waitFor();
  await localCanvas.first().waitFor();
  assert.ok(await localCanvas.evaluateAll(tiles=>tiles.some(tile=>{
   const ctx=tile.getContext('2d');
   const colors=new Set();
   for(let i=0;i<tile.width;i+=5)colors.add(ctx.getImageData(i,i,1,1).data.join(','));
   return colors.size>3;
  })),'bundled overview must render map features');
  assert.equal(localReads,1);
  const pins=overview.locator('.place-overview-pin');
  await pins.first().waitFor();
  assert.equal(await pins.count(),3); // four records, two of them sharing a map pin
  assert.equal(tileAttempts,0,'opening the local pin view must not request a basemap');
  await overview.locator('.place-overview-pin[aria-label="地图图钉：合成单个图钉"]').click();
  const dialog=page.getByRole('dialog',{name:'地点详情'});
  await dialog.getByRole('heading',{name:'合成单个图钉'}).waitFor();
  await dialog.getByRole('button',{name:'关闭详情'}).click();
  await overview.locator('.place-overview-pin[aria-label="地图图钉：这里有 2 个地点"]').click();
  const group=overview.getByRole('region',{name:'同一位置的图钉'});
  await group.getByRole('button',{name:'合成相同位置乙'}).click();
  await dialog.getByRole('heading',{name:'合成相同位置乙'}).waitFor();
  await dialog.getByRole('button',{name:'关闭详情'}).click();
  const destination=overview.getByLabel('选择看点营地');
  assert.equal(await destination.inputValue(),'overview-c');
  await destination.selectOption('overview-b');
  const getLink=async name=>new URL(await overview.getByRole('link',{name,exact:true}).getAttribute('href'));
  assert.equal((await getLink('高德看点')).searchParams.get('markers'),'122.004266,30.997864,地点1');
  assert.equal((await getLink('百度看点')).searchParams.get('location'),'31,122');
  assert.equal((await getLink('谷歌看点')).href,'https://www.google.com/maps/search/?api=1&query=31%2C122');
  await overview.getByRole('button',{name:'多点看营地'}).click();
  assert.equal(await overview.locator('input:checked').count(),0);
  await overview.getByLabel('合成单个图钉',{exact:true}).check();
  await overview.getByLabel('合成另一地点',{exact:true}).check();
  const selected=(await getLink('高德同看')).searchParams.get('markers');
  assert.equal(selected.split('|').length,2);
  assert.ok(!selected.includes('合成'));
  const button=name=>overview.getByRole('button',{name,exact:true});
  await button('上移合成另一地点').click();
  const google=await getLink('谷歌路线');
  assert.equal(google.searchParams.get('origin'),'28,119');
  assert.equal(google.searchParams.get('destination'),'30,120');
  await button('野泊同看').click();
  await button('显示全部地点').waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.place-overview-pin').length===2);
  assert.deepEqual(await pins.allTextContents(),['1','2']);
  assert.equal(await destination.inputValue(),'overview-d');
  assert.equal(await destination.locator('option').count(),2);
  await pins.first().click();
  await dialog.getByRole('heading',{name:'合成另一地点'}).waitFor();
  await dialog.getByRole('button',{name:'下一地点'}).click();
  await dialog.getByRole('heading',{name:'合成单个图钉'}).waitFor();
  await dialog.getByRole('button',{name:'关闭详情'}).click();
  await button('显示全部地点').click();
  await page.waitForFunction(()=>document.querySelectorAll('.place-overview-pin').length===3);
  await button('多点看营地').click();
  assert.equal(await overview.locator('input:checked').count(),2);
  await button('清空选择').click();
  assert.equal(await button('野泊同看').isDisabled(),true);
  await overview.getByRole('button',{name:'多点看营地'}).click();
  assert.equal(tileAttempts+alternateAttempts,0);
  await overview.getByRole('button',{name:'查看全部图钉'}).click();
  await overview.getByRole('button',{name:'在线地图',exact:true}).click();
  await overview.getByText(/在线底图暂时无法加载/u).waitFor();
  assert.ok(tileAttempts>0&&alternateAttempts>0);
  await offline.waitFor();
  await localCanvas.first().waitFor();
  mode='partial';
  const attemptedBeforePartial=alternateAttempts;
  await overview.getByRole('button',{name:'重试',exact:true}).click();
  await overview.getByText(/部分区域未加载/).waitFor();
  assert.ok(await overview.locator('img.leaflet-tile-loaded').count()>0,'one error must not hide loaded roads');
  assert.equal(alternateAttempts,attemptedBeforePartial);
  mode='ok';
  await overview.getByRole('button',{name:'重试',exact:true}).click();
  await overview.getByText(/在线地图 · OpenStreetMap/).waitFor();
  await overview.getByRole('button',{name:'离线简图'}).click();
  await localCanvas.first().waitFor();
  assert.equal(await overview.locator('img.leaflet-tile-loaded').count(),0);
  // Use a new zoom level to avoid reusing decoded successful tiles from the current document.
  await overview.getByRole('button',{name:'放大地图'}).click();
  await page.waitForFunction(()=>!document.querySelector('.leaflet-zoom-anim'));
  mode='fallback';
  await overview.getByRole('button',{name:'在线地图',exact:true}).click();
  await overview.getByText(/在线路网 · OpenFreeMap/).waitFor();
  const canvas=overview.locator('canvas.leaflet-tile-loaded').first();
  assert.ok(await canvas.evaluate(el=>{
   const ctx=el.getContext('2d');
   const pixel=y=>ctx.getImageData(el.width/2,y,1,1).data;
   return pixel(el.height/2)[3]===255&&pixel(el.height/2)[2]<pixel(20)[2];
  }),'backup tile must display the synthetic road');
  await overview.getByRole('link',{name:'OpenFreeMap',exact:true}).waitFor();
  assert.equal(await pins.count(),3,'tile errors must not remove offline pins');
  await overview.getByRole('button',{name:'返回列表'}).click();
  await overview.waitFor({state:'hidden'});
  const requestCount=tileAttempts+alternateAttempts;
  await page.getByRole('button',{name:'地图总览',exact:true}).click();
  await offline.waitFor();
  await localCanvas.first().waitFor();
  assert.equal(localReads,1,'reopening or changing map modes should reuse the same local dataset');
  assert.equal(tileAttempts+alternateAttempts,requestCount,'reopening map starts with the overlay offline');
  assert.deepEqual(pageErrors,[]);
 }finally{
  await context.close();
 }
};

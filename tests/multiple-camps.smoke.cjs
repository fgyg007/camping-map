const assert=require('node:assert/strict');

module.exports=async function multipleCampsSmoke(browser,device,{origin='http://127.0.0.1:5179',native=true}={}){
 const context=await browser.newContext({...device,serviceWorkers:'block'});
 try{
  const page=await context.newPage(),external=[],errors=[];
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin)return route.continue();
   external.push(url.host);
   return route.abort();
  });
  await page.addInitScript(native=>{
   if(native){
    window.androidBridge={};
    window.Capacitor={PluginHeaders:[{name:'MapShare',methods:[
     {name:'openBaiduRoute',rtype:'promise'},{name:'takePending',rtype:'promise'},{name:'addListener',rtype:'callback'}
    ]}],nativeCallback(){},nativePromise(_,method,value){
     if(method==='openBaiduRoute'){
      window.trip=value;
      return Promise.reject(new Error('test: app not installed'));
     }
     return Promise.resolve({});
    }};
   }
   const places=Array.from({length:11},(_,i)=>({id:'place-'+i,name:'合成地点'+(i+1),category:'其他',status:'待核实',
    notes:'不发送',lat:30+i/10,lng:120+i/10,facilities:[]}));
   localStorage.setItem('camping-map-v1',JSON.stringify({version:1,places}));
  },native);
  await page.goto(origin);
  const click=name=>page.getByRole('button',{name,exact:true}).first().click();
  await click('地图总览');
  await click('多点看营地');
  const options=page.getByRole('group',{name:'选择多处营地'});
  const boxes=options.getByRole('checkbox');
  for(let i=0;i<10;i++)await boxes.nth(i).check();
  assert.ok(await boxes.nth(10).isDisabled());
  await click('上移合成地点2');
  const gaode=new URL(await page.getByRole('link',{name:'高德同看'}).getAttribute('href'));
  assert.equal(gaode.searchParams.get('markers').split('|').length,10);
  assert.ok(!gaode.searchParams.get('markers').includes('合成'));
  await click('百度路线');
  const panel=page.getByRole('region',{name:'百度路线选项'});
  if(native){
   await click('用百度地图 App 打开全程');
   await panel.getByRole('alert').waitFor();
   assert.deepEqual(await page.evaluate(()=>window.trip),{points:[1,0,2,3,4,5,6,7,8,9].map(i=>({lat:30+i/10,lng:120+i/10}))});
  }else{
   const direct=new URL(await panel.getByRole('link',{name:'用百度地图 App 打开全程'}).getAttribute('href'));
   assert.equal(direct.protocol,/Android/.test(device.userAgent)?'bdapp:':'baidumap:');
   assert.equal(JSON.parse(direct.searchParams.get('viaPoints')).viaPoints.length,8);
  }
  const legs=await panel.locator('.route-links a').evaluateAll(items=>items.map(a=>a.href));
  assert.equal(legs.length,9);
  assert.equal(new URL(legs[0]).searchParams.get('origin'),'30.1,120.1');
  assert.equal(new URL(legs[0]).searchParams.get('destination'),'30,120');
  assert.equal(new URL(legs[8]).searchParams.get('destination'),'30.9,120.9');
  await click('谷歌路线');
  const google=await page.locator('.route-links a').evaluateAll(items=>items.map(a=>a.href));
  assert.equal(google.length,3);
  assert.deepEqual(google.map(url=>new URL(url).searchParams.get('origin')),['30.1,120.1','30.4,120.4','30.8,120.8']);
  await click('野泊同看');
  await page.waitForFunction(()=>document.querySelectorAll('.place-overview-pin').length===10);
  assert.equal(await page.locator('.place-overview-pin').first().getAttribute('title'),'合成地点2');
  await click('显示全部地点');
  await page.waitForFunction(()=>document.querySelectorAll('.place-overview-pin').length===11);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log('Multiple camps: maximum, order, private fields, Baidu app and segments, Google legs, local selection.');
 }finally{await context.close();}
};

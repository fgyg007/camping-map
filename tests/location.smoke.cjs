const assert=require('node:assert/strict');

module.exports=async function locationSmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext({...device,serviceWorkers:'block'});
 try{
  const lat=30.123456,lng=120.654321;
  // Deliberately put the closest camp last. North/south offsets are about
  // 111 km per degree, while a degree east/west is about 96 km here.
  const place=(name,dy,dx)=>({id:name,name:'合成'+name,lat:lat+dy,lng:lng+dx,
   category:'其他',status:'待核实',facilities:[]});
  const near=place('近郊',0,-.05),mid=place('河边',.12,0);
  const far=place('山谷',-.3,0),outside=place('远郊',.5,0);
  const seed={version:1,places:[far,mid,outside,near]};
  const errors=[],external=[];
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===new URL(origin).origin)return route.continue();
   external.push(url.hostname);
   return route.abort();
  });
  await context.addInitScript(({seed,lat,lng})=>{
   if(!localStorage.getItem('camping-map-v1'))localStorage.setItem('camping-map-v1',JSON.stringify(seed));
   window.locationReads=0;
   window.denyLocation=true;
   const locate=(success,failure)=>{
    window.locationReads++;
    setTimeout(()=>{
     if(window.denyLocation)failure({code:1,PERMISSION_DENIED:1,message:'Denied'});
     else success({coords:{latitude:lat,longitude:lng,accuracy:8},timestamp:Date.now()});
    },0);
   };
   Object.defineProperty(navigator,'geolocation',{value:{
    getCurrentPosition:locate,watchPosition(...args){locate(...args);return 1;},clearWatch(){}
   }});
  },{seed,lat,lng});
  const page=await context.newPage();
  page.on('pageerror',err=>errors.push(err.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const reads=()=>page.evaluate(()=>window.locationReads);
  const raw=()=>page.evaluate(()=>localStorage.getItem('camping-map-v1'));
  const names=()=>page.locator('.cards article h3').allTextContents();
  await page.goto(origin);
  await button('收藏当前位置').waitFor();
  assert.equal(await reads(),0,'opening the app must not request a position');
  const before=await raw();
  await context.setOffline(true);
  const editor=page.getByRole('dialog',{name:'添加地点'});
  await button('收藏当前位置').click();
  await page.getByRole('alert').filter({hasText:/定位|位置|权限/}).waitFor();
  assert.equal(await reads(),1);
  assert.equal(await editor.count(),0);
  assert.equal(await raw(),before);

  await page.evaluate(()=>window.denyLocation=false);
  await button('收藏当前位置').click();
  await editor.waitFor();
  assert.equal(await reads(),2);
  await editor.getByText(/定位精度约 8 米/).waitFor();
  const name=editor.getByLabel('地点名称');
  assert.ok((await name.inputValue()).trim());
  assert.equal(await editor.getByLabel('输入坐标系').inputValue(),'wgs84');
  assert.equal(Number(await editor.getByLabel('纬度',{exact:true}).inputValue()),lat);
  assert.equal(Number(await editor.getByLabel('经度',{exact:true}).inputValue()),lng);
  assert.equal(await raw(),before,'a position is a draft until the user explicitly saves it');
  await button('关闭表单').click();
  await editor.waitFor({state:'hidden'});
  assert.equal(await raw(),before);

  await button('附近营地').click();
  await button('退出附近').waitFor();
  assert.deepEqual(await names(),[near.name,mid.name],'default radius must be 20 km, nearest first');
  await button('5 公里').click();
  assert.deepEqual(await names(),[near.name]);
  await button('50 公里').click();
  assert.deepEqual(await names(),[near.name,mid.name,far.name]);
  await button('20 公里').click();
  assert.deepEqual(await names(),[near.name,mid.name]);
  // Both the nearest and the out-of-range camp match the same search.
  const search=page.getByRole('textbox',{name:'搜索地点'});
  await search.fill('郊');
  assert.deepEqual(await names(),[near.name]);
  await button('地图总览').click();
  const map=page.getByRole('region',{name:'地图总览'});
  const pins=map.locator('[aria-label^="地图图钉："]');
  await map.getByText(/1 个地点/).waitFor();
  await pins.first().waitFor();
  assert.equal(await pins.count(),1);
  assert.equal(await pins.first().getAttribute('aria-label'),'地图图钉：'+near.name);
  await search.fill('远郊');
  await map.getByText(/0 个地点/).waitFor();
  assert.equal(await pins.count(),0,'an out-of-range search must clear all camp pins');
  await search.fill('');
  await map.getByText(/2 个地点/).waitFor();
  await pins.nth(1).waitFor();
  assert.deepEqual(await pins.evaluateAll(list=>list.map(pin=>pin.getAttribute('aria-label'))),
   [near,mid].map(p=>'地图图钉：'+p.name));
  await button('返回列表').click();
  assert.deepEqual(await names(),[near.name,mid.name]);
  await button('退出附近').click();
  assert.deepEqual(await names(),seed.places.map(p=>p.name));
  assert.equal(await reads(),3,'changing radius should reuse the requested point');
  assert.equal(await raw(),before,'nearby search should not save a location');

  await button('收藏当前位置').click();
  await name.fill('合成定位收藏');
  await button('保存地点').click();
  await editor.waitFor({state:'hidden'});
  await page.getByRole('heading',{name:'合成定位收藏',exact:true}).waitFor();
  const saved=JSON.parse(await raw()).places;
  assert.equal(saved.length,seed.places.length+1);
  const record=saved.find(p=>p.name==='合成定位收藏');
  assert.deepEqual([record.lat,record.lng],[lat,lng]);
  assert.equal(record.favorite,true);
  await context.setOffline(false);
  await page.reload();
  await page.getByRole('heading',{name:'合成定位收藏',exact:true}).waitFor();
  assert.equal(await reads(),0,'reopening the app must not request another position');
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log('Location: opt-in positioning, denial, retry, offline draft/save and nearby list/map filters passed.');
 }finally{await context.close();}
};

const assert=require('node:assert/strict');

module.exports=async function windowSyncSmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext({...device,serviceWorkers:'block'});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const errors=[];
  const a=await context.newPage(),b=await context.newPage();
  for(const page of [a,b])page.on('pageerror',err=>errors.push(err.message));
  const original='合成原有营地',added='合成新营地';
  const seed={version:2,places:[{
   id:'sync-1',name:original,lat:30,lng:120,category:'其他',status:'待核实',facilities:[],
   visitReports:[{
    id:'sync-visit',date:'2026-05-10',outcome:'到达营位',conditions:'雨后泥泞，Gravel 路面',
    vehicle:{model:'合成车',lengthMm:4800,widthMm:1800,heightMm:1700}
   }]
  }]};
  await a.goto(origin);
  await a.evaluate(data=>localStorage.setItem('camping-map-v1',JSON.stringify(data)),seed);
  await Promise.all([a.reload(),b.goto(origin)]);
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  const names=page=>page.locator('.cards article h3').allTextContents();
  const stored=()=>a.evaluate(()=>JSON.parse(localStorage.getItem('camping-map-v1')).places);
  await button(b,'收藏'+original).waitFor();

  // B opened before the new camp existed. Its favourite action must keep A's addition.
  await button(a,'添加地点').first().click();
  const create=a.getByRole('dialog',{name:'添加地点'});
  await create.getByLabel('地点名称').fill(added);
  await create.getByLabel('纬度',{exact:true}).fill('31');
  await create.getByLabel('经度',{exact:true}).fill('121');
  await button(create,'保存地点').click();
  await create.waitFor({state:'hidden'});
  assert.equal((await stored()).length,2);
  await button(b,'收藏'+original).click();
  await button(b,'取消收藏'+original).waitFor();
  await Promise.all([a.reload(),b.reload()]);
  for(const page of [a,b]){
   await button(page,'取消收藏'+original).waitFor();
   assert.deepEqual((await names(page)).sort(),[original,added].sort(),'a stale tab overwrote the new camp');
  }

  const search=a.getByRole('textbox',{name:'搜索地点'});
  for(const term of ['雨后泥泞','gravel']){
   await search.fill(term);
   assert.deepEqual(await names(a),[original],`visit condition search failed for ${term}`);
  }
  await search.fill('');

  // The same field was edited twice. Keep the second draft open for reconciliation.
  async function edit(page,note){
   await page.getByRole('heading',{name:original,exact:true}).click();
   await button(page.getByRole('dialog',{name:'地点详情'}),'编辑').click();
   const form=page.getByRole('dialog',{name:'编辑地点'});
   await form.getByLabel('现场备注').fill(note);
   return form;
  }
  const saved='合成先保存的备注',draft='合成另一个窗口的草稿';
  const first=await edit(a,saved),second=await edit(b,draft);
  await button(first,'保存地点').click();
  await first.waitFor({state:'hidden'});
  await button(second,'保存地点').click();
  await second.getByRole('alert').waitFor();
  assert.equal(await second.getByLabel('现场备注').inputValue(),draft);
  const records=await stored();
  assert.equal(records.length,2);
  assert.equal(records.find(p=>p.id==='sync-1').notes,saved);
  assert.deepEqual(errors,[]);
  console.log('Window sync: new camp and favourite retained, visit conditions searchable, conflicting draft preserved.');
 }finally{await context.close();}
};

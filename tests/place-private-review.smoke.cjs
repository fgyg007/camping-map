const assert=require('node:assert/strict');

module.exports=async function placePrivateReviewSmoke(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext({...device,viewport:{width:345,height:650},hasTouch:true,isMobile:true,timezoneId:'Asia/Shanghai'});
 try{
  await context.addInitScript(()=>{
   if(location.protocol==='about:')return;
   if(localStorage.getItem('camping-map-v1'))return;
   const place=(id,name,lat,lng)=>({id,name,lat,lng,category:'其他',status:'待核实',facilities:[]});
   localStorage.setItem('camping-map-v1',JSON.stringify({version:1,places:[
    place('review-empty','合成只收藏地点',30,120),
    {...place('review-existing','合成原有点评地点',31,121),rating:4,review:'合成原有短评'},
   ]}));
  });
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-31T17:05:00Z'));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin);
  await page.getByRole('button',{name:'添加地点',exact:true}).first().click();
  const creation=page.getByRole('dialog',{name:'添加地点'});
  await creation.waitFor();
  assert.equal(await creation.getByRole('combobox',{name:'我的评分'}).count(),0);
  const verification=creation.getByLabel('核实日期（可不填）');
  assert.equal(await verification.getAttribute('max'),'2027-01-01');
  assert.equal(await creation.getByLabel('实测日期').inputValue(),'2027-01-01');
  await verification.fill('2027-01-02');
  assert.equal(await verification.evaluate(e=>e.validity.rangeOverflow),true);
  await verification.fill('2027-01-01');
  assert.equal(await verification.evaluate(e=>e.validity.valid),true);
  await creation.getByRole('button',{name:'关闭表单'}).click();
  const showPlace=title=>page.locator('.card-main').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();
  const detail=page.getByRole('dialog',{name:'地点详情'});
  const overview=()=>detail.getByRole('tabpanel',{name:'概览'});
  const review=()=>overview().getByRole('region',{name:'我的私人点评'});
  const score=()=>review().getByRole('combobox',{name:'我的评分'});
  const note=()=>review().getByRole('textbox',{name:'我的短评'});
  const close=()=>detail.getByRole('button',{name:'关闭详情'}).click();
  const edit=()=>detail.getByRole('button',{name:'编辑',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'编辑地点'});
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('camping-map-v1')).places);

  await showPlace('合成只收藏地点');
  await review().getByRole('button',{name:'添加点评'}).click();
  assert.equal(await score().inputValue(),'');assert.equal(await note().inputValue(),'');
  await score().selectOption('2');await note().fill('合成草稿，稍后保存');
  await edit();
  assert.equal(await detail.isVisible(),false);
  await editor.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal(await note().inputValue(),'合成草稿，稍后保存');
  assert.equal(await score().evaluate(e=>e===document.activeElement),true);
  await detail.getByRole('tab',{name:'导航'}).click();
  await detail.getByRole('tab',{name:'概览'}).click();
  assert.equal(await note().inputValue(),'合成草稿，稍后保存');

  await detail.getByRole('button',{name:'下一地点'}).click();
  await detail.getByRole('heading',{name:'合成原有点评地点'}).waitFor();
  await review().getByRole('button',{name:'编辑点评'}).click();
  assert.equal(await score().inputValue(),'4');assert.equal(await note().inputValue(),'合成原有短评');
  await note().fill('合成取消的短评');
  await review().getByRole('button',{name:'取消点评'}).click();
  await review().getByText('合成原有短评',{exact:true}).waitFor();
  // Saving a different place must keep the first draft private and editable.
  await edit();
  await editor.getByLabel('核实日期（可不填）').fill('2027-01-01');
  await editor.getByRole('button',{name:'保存地点'}).click();
  await detail.waitFor();
  assert.equal((await stored())[1].verifiedAt,'2027-01-01');
  assert.equal((await stored())[0].review,undefined);
  let prompt='';
  page.once('dialog',dialog=>{prompt=dialog.message();return dialog.dismiss();});
  await close();
  assert.match(prompt,/未保存的点评/);

  await detail.getByRole('button',{name:'上一地点'}).click();
  assert.equal(await score().inputValue(),'2');assert.equal(await note().inputValue(),'合成草稿，稍后保存');
  await edit();
  await editor.getByLabel('现场备注').fill('合成现场备注');
  await editor.getByRole('button',{name:'保存地点'}).click();
  assert.equal(await note().inputValue(),'合成草稿，稍后保存');
  assert.equal((await stored())[0].notes,'合成现场备注');
  assert.equal((await stored())[0].review,undefined);
  await review().getByRole('button',{name:'保存点评'}).click();
  await review().getByText('合成草稿，稍后保存',{exact:true}).waitFor();
  await close();
  await page.reload();
  await showPlace('合成只收藏地点');
  await review().getByRole('button',{name:'编辑点评'}).click();
  assert.equal(await score().inputValue(),'2');assert.equal(await note().inputValue(),'合成草稿，稍后保存');
  await review().getByRole('button',{name:'取消点评'}).click();
  await close();
  // Only the deleted place's draft is discarded on explicit confirmation.
  await showPlace('合成只收藏地点');
  await review().getByRole('button',{name:'编辑点评'}).click();
  await note().fill('合成保留草稿');
  await detail.getByRole('button',{name:'下一地点'}).click();
  await review().getByRole('button',{name:'编辑点评'}).click();
  await note().fill('合成随地点删除的草稿');
  page.once('dialog',dialog=>{prompt=dialog.message();return dialog.accept();});
  await detail.getByRole('button',{name:'删除',exact:true}).click();
  await detail.getByRole('heading',{name:'合成只收藏地点'}).waitFor();
  assert.match(prompt,/未保存的点评也会丢弃/);
  assert.equal(await note().inputValue(),'合成保留草稿');
  assert.equal(await detail.getByRole('button',{name:'下一地点'}).isEnabled(),false);
  await review().getByRole('button',{name:'取消点评'}).click();
  await close();
  await detail.waitFor({state:'hidden'});

  // A different tab changed this review. A rejected async save must keep the draft.
  await showPlace('合成只收藏地点');
  await review().getByRole('button',{name:'编辑点评'}).click();
  await note().fill('合成冲突草稿');
  const second=await context.newPage();
  try{
   await second.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   await second.goto(origin);
   await second.evaluate(()=>{
    const data=JSON.parse(localStorage.getItem('camping-map-v1'));
    data.places[0].review='合成其他窗口的点评';
    localStorage.setItem('camping-map-v1',JSON.stringify(data));
   });
   await review().getByRole('button',{name:'保存点评'}).click();
   await review().getByRole('alert').waitFor();
   assert.equal(await note().inputValue(),'合成冲突草稿');
   assert.equal((await stored())[0].review,'合成其他窗口的点评');
  }finally{await second.close();}
 }finally{await context.close();}
};

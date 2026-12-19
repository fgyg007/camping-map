const assert=require('node:assert/strict');

module.exports=async function mapImport(browser,device,{origin='http://127.0.0.1:5179'}={}){
 const context=await browser.newContext({...device,viewport:{width:320,height:640}});
 try{
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await context.addInitScript(()=>{
   window.reads=0;
   Object.defineProperty(navigator,'clipboard',{value:{readText:async()=>{
    window.reads++;
    if(window.reads===1)return '分享地点 https://wb.amap.com/?q=39.910226,116.403714,合成湖岸';
    throw Error('denied');
   }}});
  });
  const page=await context.newPage();
  await page.goto(origin);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  const link=page.getByLabel('地图分享链接'),name=page.getByLabel('地点名称');
  const lat=page.getByLabel('纬度',{exact:true});
  const system=page.getByLabel('输入坐标系');
  const readCount=()=>page.evaluate(()=>window.reads);
  await button('粘贴导入').waitFor();
  assert.equal(await readCount(),0);
  await button('粘贴导入').click();
  await page.getByText(/来源：高德地图分享/).waitFor();
  assert.equal(await readCount(),1);
  assert.equal(await name.inputValue(),'合成湖岸');
  assert.equal(await system.inputValue(),'wgs84');
  assert.equal(await system.isDisabled(),true);
  assert.equal(await page.evaluate(()=>localStorage.getItem('camping-map-v1')),null);
  await button('保存地点').click();
  await name.waitFor({state:'hidden'});
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('camping-map-v1')).places[0]);
  assert.ok(Math.abs(saved.lat-39.908823)<.000001);
  assert.ok(!JSON.stringify(saved).includes('amap.com'));
  await page.getByRole('button',{name:/从地图链接导入/}).click();
  assert.equal(await link.evaluate(el=>el===document.activeElement),true);
  assert.equal(await readCount(),1);
  await button('粘贴').click();
  await page.getByText(/无法读取剪贴板/).waitFor();
  await link.fill('https://j.map.baidu.com/ab/Example');
  await page.getByText(/无法自动展开短链接/).waitFor();
  assert.equal(await lat.inputValue(),'');
  await link.fill('https://api.map.baidu.com/marker?location=30,120&coord_type=wgs84&title=合成山林');
  assert.equal(await name.inputValue(),'合成山林');
  await button('手动重填坐标').click();
  assert.equal(await name.inputValue(),'合成山林');
  assert.equal(await link.inputValue(),'');
  assert.equal(await lat.inputValue(),'');
  assert.equal(await system.isEnabled(),true);
  await button('关闭表单').click();
  await button('添加地点').click();
  assert.equal(await link.isVisible(),true);
  assert.equal(await readCount(),2);
  assert.ok(await link.evaluate(el=>el.getBoundingClientRect().bottom<innerHeight&&el.getBoundingClientRect().width>130));
 }finally{await context.close();}
};

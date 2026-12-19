import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePhotos} from '../src/photos.js';
import {photoUsage,formatPhotoBytes,availableSiteBytes,backupStatus} from '../src/photo-usage.js';

const [four,five,six]=validatePhotos(['data:image/jpeg;base64,/9j/AA==','data:image/jpeg;base64,/9j/AAA=','data:image/jpeg;base64,/9j/AAAA']);

test('JPEG sizes count every saved photo in places and reports, not Base64 characters',()=>{
 const places=[
  {id:'empty',name:'无图',visitReports:[{photos:[]}]},
  {id:'reports',name:'仅实测',visitReports:[{photos:[four]},{photos:[five]}]},
  {id:'both',name:'两种照片',photos:[six,four],visitReports:[{photos:[five]}]},
 ];
 assert.deepEqual(photoUsage(places),{
  count:5,placeCount:2,visitCount:3,bytes:24,uniqueCount:3,uniqueBytes:15,
  rows:[
   {id:'both',name:'两种照片',placeCount:2,visitCount:1,bytes:15},
   {id:'reports',name:'仅实测',placeCount:0,visitCount:2,bytes:9},
  ],
 });
 assert.deepEqual(places.map(p=>p.id),['empty','reports','both']);
 assert.deepEqual(photoUsage([{id:'empty'}]),{count:0,placeCount:0,visitCount:0,bytes:0,uniqueCount:0,uniqueBytes:0,rows:[]});
});

test('storage estimates require both quota and usage and never show a negative balance',()=>{
 for(const info of [undefined,{},{quota:500},{quota:0,usage:0},{usage:-1,quota:500},{usage:0,quota:Infinity}])
  assert.equal(availableSiteBytes(info),null);
 assert.equal(availableSiteBytes({quota:500,usage:501}),0);
 assert.equal(availableSiteBytes({quota:500,usage:200}),300);
 assert.equal(formatPhotoBytes(0),'0 B');
 assert.equal(formatPhotoBytes(90000),'90 KB');
 assert.equal(formatPhotoBytes(1500000),'1.5 MB');
 assert.equal(formatPhotoBytes(2500000000),'2.5 GB');
});

test('backup reminder handles unavailable dates and begins 30 days after export',()=>{
 const when='2026-04-01T08:30:00.000Z',time=Date.parse(when);
 const threshold=time+30*24*60*60*1000;
 for(const input of [null,undefined,'','bad date'])
  assert.deepEqual(backupStatus(input,time),{date:null,due:true});
 for(const input of [time,String(time),when]){
  assert.equal(backupStatus(input,threshold-1).due,false);
  assert.deepEqual(backupStatus(input,threshold),{date:new Date(when),due:true});
 }
});

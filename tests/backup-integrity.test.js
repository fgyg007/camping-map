import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseBackupDocument,serializeBackupDocument,validatePlace} from '../src/data.js';
import {
 applyPlaceImport,makeSelectedExport,parsePlaceImportDocument,planPlaceImport,
 prepareImportedPlace,previewPlaceImport,
} from '../src/place-exchange.js';

const camp=validatePlace({id:'camp-a',name:'合成营地',lat:30,lng:110,category:'湖畔',status:'待核实',facilities:[]});
function planFromFile(existing,text,ownBackup=true){
 const {places,kind}=parsePlaceImportDocument(text);
 const incoming=places.map(p=>prepareImportedPlace(p,{kind,ownBackup}));
 return planPlaceImport(existing,incoming,{kind,ownBackup});
}

test('restoring a backup preserves distinct private records at the same named pin',()=>{
 for(const change of [{review:'夜间很安静'},{rating:4},{favorite:true},{createdAt:'2026-11-20T03:00:00.000Z'}]){
  const other={...camp,id:'camp-b',...change};
  for(const places of [[camp,other],[other,camp]]){
   const text=serializeBackupDocument(places);
   const plan=planFromFile([],text);
   assert.equal(plan.duplicates,0);
   assert.deepEqual(previewPlaceImport(plan).additions,places);
   assert.deepEqual(applyPlaceImport(plan),{places,added:2,merged:0,skipped:0});
   const repeated=planFromFile(places,text);
   assert.equal(repeated.duplicates,2);
   assert.deepEqual(applyPlaceImport(repeated).places,places);
  }
 }
});

test('a differing backup review is offered for comparison without overwriting the local review',()=>{
 const local={...camp,review:'本地点评'};
 for(const id of [local.id,'camp-b']){
  const incoming={...camp,id,review:'备份点评'};
  const plan=planFromFile([local],serializeBackupDocument([incoming]));
  assert.equal(plan.duplicates,0);
  assert.deepEqual(plan.conflicts[0].differences,['review']);
  assert.deepEqual(applyPlaceImport(plan).places,[local]);
  const copy=applyPlaceImport(plan,{0:'separate'},{createId:()=> 'camp-copy'});
  assert.deepEqual(copy.places,[local,{...incoming,id:id===local.id?'camp-copy':id}]);
  if(id===local.id)assert.throws(()=>applyPlaceImport(plan,{0:'separate'},{createId:()=> ' '}),/编号/);
 }
});

test('reused IDs and public differences still require a choice within one backup',()=>{
 for(const change of [{id:camp.id},{id:'camp-b',notes:'不同的现场记录'}]){
  const incoming={...camp,review:'第二条',...change};
  const plan=planFromFile([],serializeBackupDocument([camp,incoming]));
  assert.equal(plan.duplicates,0);
  assert.equal(plan.conflicts.length,1);
  assert.deepEqual(applyPlaceImport(plan).places,[camp]);
 }
});

test('sharing and unchecked personal restore ignore private fields in both comparisons',()=>{
 const local={...camp,review:'本地点评',favorite:true,rating:5};
 const places=[{...camp,review:'备份点评'},{...camp,id:'camp-b',rating:2}];
 for(const text of [makeSelectedExport(places,places.map(p=>p.id)),serializeBackupDocument(places)]){
  const plan=planFromFile([local],text,false);
  assert.equal(plan.duplicates,2);
  assert.deepEqual(applyPlaceImport(plan).places,[local]);
 }
});

test('stored and imported places require nonblank string IDs, while new drafts receive one',()=>{
 const {id,...draft}=camp;
 assert.ok(validatePlace(draft).id.trim());
 for(const badId of ['', ' \t\n',null,42,false,{},[],undefined]){
  const invalid={...draft,id:badId};
  if(badId!==undefined)assert.throws(()=>validatePlace(invalid),/ID/);
  for(const version of [1,2]){
   for(const kind of [undefined,'place-share']){
    const text=JSON.stringify({version,kind,places:[camp,invalid]});
    assert.throws(()=>parseBackupDocument(text),/ID/);
    assert.throws(()=>parsePlaceImportDocument(text),/ID/);
   }
  }
 }
 const legacy=JSON.stringify({version:1,places:[camp]});
 assert.equal(parseBackupDocument(legacy).places[0].id,id);
 assert.equal(parsePlaceImportDocument(legacy).places[0].id,id);
});

import {textChunks} from '../src/backup-chunks.js';
import {backupParts} from '../src/data.js';

test('portable backup chunks preserve empty libraries, Unicode, long photos and vehicle data',()=>{
 const limit=1024*1024;
 const parts=['野'.repeat(limit-1),'🏕️','a'.repeat(2*limit),'一'];
 const chunks=[...textChunks(parts)];
 assert.ok(chunks.every(s=>s.length>0&&s.length<=limit));
 assert.equal(Buffer.concat(chunks.map(s=>Buffer.from(s))).toString('utf8'),parts.join(''));
 const photo='data:image/jpeg;base64,/9j/'+ 'A'.repeat(120000);
 const many=Array.from({length:9},(_,i)=>({...camp,id:'camp'+i,photos:[photo]}));
 const vehicle={model:'合成车',lengthMm:'',widthMm:'',heightMm:'',clearanceMm:200,catalogId:''};
 for(const places of [[],[camp],many]){
  const file=[...textChunks(backupParts(places,vehicle))].join('');
  assert.deepEqual(parseBackupDocument(file),{places,vehicle});
 }
});

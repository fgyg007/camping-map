import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeLibrary,matchesSearch} from '../src/library.js';
const a={id:'a',name:'原营地',favorite:false,facilities:[]};
const b={...a,id:'b',name:'新增营地'};
const fav={...a,favorite:true};
const vehicle={model:'合成车'};
const doc=(places,vehicle=null)=>({places,vehicle});

test('concurrent addition and favourite preserve both changes regardless of order',()=>{
 assert.deepEqual(mergeLibrary(doc([a]),doc([fav]),doc([b,a],vehicle)),doc([b,fav],vehicle));
 assert.deepEqual(mergeLibrary(doc([a]),doc([b,a],vehicle),doc([fav])),doc([b,fav],vehicle));
});
test('a stale view cannot restore a deletion, overwrite another edit or replace a vehicle',()=>{
 assert.deepEqual(mergeLibrary(doc([a,b]),doc([fav,b]),doc([a])),doc([fav]));
 assert.equal(mergeLibrary(doc([a]),doc([fav]),doc([])),null);
 assert.equal(mergeLibrary(doc([a]),doc([]),doc([fav])),null);
 assert.equal(mergeLibrary(doc([a]),doc([fav]),doc([{...a,name:'已经修改'}])),null);
 assert.equal(mergeLibrary(doc([]),doc([],vehicle),doc([],{model:'另一台车'})),null);
});
test('visit search includes conditions, approach, model and outcome, excluding photos and IDs',()=>{
 const p={...a,visitReports:[{conditions:'雨后泥泞',approach:'国道',outcome:'途中掉头',notes:'陡坡',vehicle:{model:'SUV'},id:'secret',photos:['secret']}]};
 for(const q of ['雨后泥泞','国道','途中','陡坡','suv'])assert.ok(matchesSearch(p,q));
 assert.equal(matchesSearch(p,'secret'),false);
});

test('saving a different record does not silently discard another open review draft',()=>{
 assert.equal(mergeLibrary(doc([a,b]),doc([fav,b]),doc([a]),['b']),null);
 assert.equal(mergeLibrary(doc([a,b]),doc([fav,b]),doc([a,{...b,review:'另一窗口已评'}]),['b']),null);
});

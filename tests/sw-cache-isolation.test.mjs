import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('activation removes old Habit Quest caches but retains current version and unrelated caches',async()=>{
 const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
 const current=sw.match(/const CACHE="([^"]+)";/)?.[1];
 assert.match(current,/^habit-quest-offline-v\d+/,'current cache must have a versioned name');
 const old=['habit-quest-offline-v18-group-boss-steps','habit-quest-offline-v19-cache-isolation'];
 assert.ok(!old.includes(current),'current cache must not use a retired version');
 const keys=[...old,current,'other-app-cache'];
 const handlers={},deleted=[];
 const self={addEventListener:(name,fn)=>handlers[name]=fn,clients:{claim:()=>Promise.resolve()}};
 const caches={keys:async()=>keys,delete:async key=>{deleted.push(key);return true}};
 vm.runInNewContext(sw,{self,caches});
 let pending;
 handlers.activate({waitUntil:p=>pending=p});
 await pending;
 assert.deepEqual(deleted,old,'only old Habit Quest cache keys should be deleted');
 assert.ok(!deleted.includes(current));
 assert.ok(!deleted.includes('other-app-cache'));
});

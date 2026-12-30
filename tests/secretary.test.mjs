import test from 'node:test';import assert from 'node:assert/strict';
import '../secretary/inbox-core.js';
const c=globalThis.SecretaryCore;
const now=Date.parse('2026-12-30T09:00:00+09:00');
const task=(id,due,status='open',priority='normal')=>({id,title:id,category:'other',priority,due_date:due,status,created_at:'2026-12-30T00:00:00Z'});
test('JST date rollover and open tasks grouped without duplicate or completed tasks',()=>{
 assert.equal(c.day(Date.parse('2026-12-29T15:00:00Z')),'2026-12-30');
 const rows=[task('late','2026-12-29'),task('now','2026-12-30'),task('later','2026-12-31'),task('none',null),task('done','2026-12-30','done'),task('hold',null,'archived')];
 assert.deepEqual(c.groups(rows,'open',now).map(g=>g.items.map(x=>x.id)),[['late'],['now'],['later'],['none']]);
 assert.deepEqual(c.counts(rows,now),{open:4,due:2,done:1,archived:1});
 assert.deepEqual(c.groups(rows,'done',now)[0].items.map(x=>x.id),['done']);
});
test('same due date sorts priority, title is normalized, malformed rows rejected',()=>{
 assert.deepEqual(c.groups([task('low','2026-12-30','open','low'),task('high','2026-12-30','open','high')],'open',now)[0].items.map(x=>x.id),['high','low']);
 assert.equal(c.cleanTitle('  資料   確認  '),'資料 確認');
 assert.equal(c.valid({id:'x',title:'x',status:'bad'}),false);
});

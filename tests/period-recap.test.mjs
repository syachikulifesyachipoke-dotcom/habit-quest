import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const context={window:{}};
for(const file of ['period-recap.js','habit-lifecycle.js','habit-groups.js'])
 vm.runInNewContext(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),context);
const {HabitQuestPeriodRecap:R,HabitQuestLifecycle:L,HabitQuestGroups:G}=context.window;
const plain=x=>JSON.parse(JSON.stringify(x));
test('Monday after week end is exact; Tuesday still shows the same closed week',()=>{
 for(const today of ['2026-12-28','2026-12-29','2027-01-03']){
  const p=R.period(today,'week');assert.equal(p.start,'2026-12-21');assert.equal(p.end,'2026-12-27');assert.equal(p.days.length,7);
 }
 const next=R.period('2027-01-04','week');
 assert.equal(next.start,'2026-12-28');assert.equal(next.end,'2027-01-03');
});
test('calendar months respect year rollover and leap days, not rolling 30 days',()=>{
 assert.equal(R.period('2027-01-01','month').start,'2026-12-01');
 assert.equal(R.period('2027-01-01','month').end,'2026-12-31');
 assert.equal(R.period('2028-03-01','month').days.length,29);
 assert.equal(R.period('2027-03-01','month').days.length,28);
 assert.equal(R.period('2027-03-01','month',1).start,'2027-01-01');
});
test('both reports are pending independently when the first of the month is Monday',()=>{
 const pending=seen=>plain(R.pending('2027-03-01','2027-01-01',seen).map(x=>x.kind));
 assert.deepEqual(pending({}),['week','month']);
 assert.deepEqual(pending({week:'2027-02-22'}),['month']);
 assert.deepEqual(pending({week:'2027-02-22',month:'2027-02-01'}),[]);
 assert.deepEqual(plain(R.pending('2027-03-03','2027-03-01',{})),[]);
 assert.deepEqual(plain(R.pending('2027-03-03','2027-01-01',{}).map(x=>x.kind)),['week','month']);
});
test('period report counts group-days once, excludes inactive and future days, and distinguishes Oura missing',()=>{
 const p=R.period('2027-03-01','week');
 const habits=[
  L.create({id:'study',name:'勉強',target:7},'2027-02-23'),
  L.archive(L.create({id:'read',name:'読書',target:7},'2027-02-01'),'2027-02-25'),
  L.create({id:'oura_walking',name:'歩数',target:5,missionEnabled:false},'2027-02-01')
 ];
 const checks={'2027-02-22':{study:true},'2027-02-23':{study:true,read:true},
  '2027-02-25':{read:true},'2027-02-26':{oura_walking:true},'2027-03-01':{study:true}};
 const before=JSON.stringify({habits,checks});
 const steps={'2027-02-25':8000,'2027-02-26':8001};
 const report=R.summarize({period:p,habits,checks,activeOn:L.activeOn,groupFor:G.groupFor,
  isMissing:(d,id)=>id==='oura_walking'&&!Object.hasOwn(steps,d),weekly:start=>({target:7,done:1,complete:false}),stepsFor:d=>steps[d]});
 assert.equal(report.checks,3);assert.equal(report.days,2);
 assert.equal(report.groups[0].days,1);assert.equal(report.groups[0].checks,2);
 assert.equal(report.groups[2].days,1);
 assert.deepEqual(plain(report.rows.map(({done,observed,missing})=>[done,observed,missing])),[[1,6,0],[1,3,0],[1,2,5]]);
 assert.deepEqual(plain(report.steps),{observed:2,achieved:1});
 assert.equal(report.weeks[0].start,'2027-02-22');
 assert.equal(JSON.stringify({habits,checks}),before);
});
test('monthly completed-week list only uses Sundays inside the month',()=>{
 const p=R.period('2027-01-01','month');
 const report=R.summarize({period:p,habits:[],checks:{},activeOn:()=>true,groupFor:()=>'',isMissing:()=>false,weekly:()=>({target:0}),stepsFor:()=>undefined});
 assert.deepEqual(plain(report.weeks.map(w=>w.start)),['2026-11-30','2026-12-07','2026-12-14','2026-12-21']);
});
test('invalid dates and invalid history offsets do not produce reports',()=>{
 assert.equal(R.period('2027-02-30','week'),null);
 assert.equal(R.period('2027-03-01','day'),null);
 assert.equal(R.period('2027-03-01','month',-1),null);
});

test('habit streak crosses period boundaries and stops exactly at missing or inactive days',()=>{
 const habit=L.create({id:'study',name:'学習',target:7},'2026-12-27');
 const checks={};
 for(const day of ['2026-12-30','2026-12-31','2027-01-01','2027-01-02'])checks[day]={study:true};
 const base={habit,checks,activeOn:L.activeOn};
 assert.equal(R.habitStreak({...base,end:'2027-01-02'}),4);
 assert.equal(R.habitStreak({...base,end:'2027-01-03'}),0);
 assert.equal(R.habitStreak({...base,end:'2027-01-03',graceToday:true}),4);
 assert.equal(R.habitStreak({...base,end:'2027-01-04',graceToday:true}),0);
 assert.equal(R.habitStreak({...base,end:'2027-01-02',activeOn:(_h,d)=>d!=='2026-12-31'}),2);
 assert.equal(R.habitStreak({...base,end:'2027-01-02',activeOn:()=>false,graceToday:true}),0);
 const p=R.period('2027-01-01','month');
 const report=R.summarize({period:p,habits:[habit],checks,activeOn:L.activeOn,groupFor:G.groupFor,isMissing:()=>false,weekly:()=>({}),stepsFor:()=>null});
 assert.equal(report.rows[0].streak,2);
 assert.equal(report.rows[0].done,2);
});

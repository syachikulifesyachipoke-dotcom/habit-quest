import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=fs.readFileSync(path.join(root,'index.html'),'utf8');
const a=source.indexOf('function reconcileOuraHabits(daily,workouts){');
const b=source.indexOf('async function renderOuraCandidates(daily){',a);
const c=source.indexOf('async function checkOuraConnection(',b);
assert.ok(a>=0&&b>a&&c>b,'Oura production logic must be extracted');
const w={};
vm.runInNewContext(fs.readFileSync(path.join(root,'oura-steps.js'),'utf8'),{window:w});

function setup({workoutError=false,blocked=false,suppressed=false}={}){
 const state={habits:[{id:'oura_walking',name:'ウォーキング',target:5,activeIntervals:[]}],
  checks:{},ouraAutoKeys:[],ouraSuppressedKeys:suppressed?['2026-12-23|oura_walking']:[],ouraIgnoredTypes:[]};
 const area={textContent:'',innerHTML:''};
 let stores=0;
 const selectChain={
  select(){return this},eq(){return this},order(){return this},
  async limit(){return workoutError?{error:{message:'temporary outage'}}:{data:[],error:null}}
 };
 const ctx={
  window:{HabitQuestOuraSteps:w.HabitQuestOuraSteps,
   HabitQuestLifecycle:{activeOn:()=>true,create:h=>h}},
  cloud:{client:{from:table=>table==='oura_workouts'?selectChain:null},user:{id:'fixture'},
    ready:!blocked,blocked},
  state,ouraSyncStats:null,
  $:id=>id==='ouraCandidates'?area:null,
  isoToday:()=> '2026-12-25',
  ouraWakeDay:()=>null,ouraWorkoutHabit:()=>null,
  safeOuraAutoKeys:keys=>Array.isArray(keys)?keys:[],
  HIDDEN_OURA_HABITS:new Set(),
  OURA_ACTIVITY_HABITS:{walking:{id:'oura_walking',name:'ウォーキング',target:5,icon:'footsteps'}},
  awardCompletedOuraWeeks:()=>false,
  store:()=>stores++,render:()=>{},toast:()=>{},
  habitIconSvg:()=>'<svg></svg>',esc:s=>s,updateOuraAutoStatus:()=>{}
 };
 vm.runInNewContext(source.slice(a,c),ctx);
 return {ctx,state,area,stores:()=>stores};
}
const daily=[{day:'2026-12-21',steps:11368},{day:'2026-12-23',steps:11604},
 {day:'2026-12-24',steps:7798}];

test('default Oura sync backfills 30 days, while explicit history retains 184',()=>{
 assert.equal(w.HabitQuestOuraSteps.syncWindowDays(false),30);
 assert.equal(w.HabitQuestOuraSteps.syncWindowDays(true),184);
 assert.match(source,/const days=window\.HabitQuestOuraSteps\.syncWindowDays\(history\)/);
});

test('Oura workout API failure never blocks qualified daily walking',async()=>{
 const t=setup({workoutError:true});
 await t.ctx.renderOuraCandidates(daily);
 assert.equal(t.state.checks['2026-12-21']?.oura_walking,true);
 assert.equal(t.state.checks['2026-12-23']?.oura_walking,true);
 assert.equal(t.state.checks['2026-12-24']?.oura_walking,undefined);
 assert.equal(t.stores(),1);
 assert.match(t.area.innerHTML,/歩数の判定は継続/);
 await t.ctx.renderOuraCandidates(daily);
 assert.equal(t.stores(),1,'repeated Oura fetch must not grant a second check');
});

test('cloud sync conflicts remain protected, and have an explicit warning',async()=>{
 const t=setup({blocked:true,workoutError:true});
 await t.ctx.renderOuraCandidates(daily);
 assert.equal(t.stores(),0);
 assert.equal(Object.keys(t.state.checks).length,0);
 assert.match(t.area.textContent,/クラウド同期が未完了/);
 assert.match(t.area.textContent,/JSONバックアップ/);
 // After genuine conflict resolution, a fresh fetch can add eligible checks.
 t.ctx.cloud.ready=true;t.ctx.cloud.blocked=false;
 await t.ctx.renderOuraCandidates(daily);
 assert.equal(t.state.checks['2026-12-21'].oura_walking,true);
});

test('previously suppressed walking days stay suppressed even after a recovery backfill',async()=>{
 const t=setup({suppressed:true});
 await t.ctx.renderOuraCandidates(daily);
 assert.equal(t.state.checks['2026-12-21']?.oura_walking,true);
 assert.equal(t.state.checks['2026-12-23']?.oura_walking,undefined);
 assert.deepEqual(t.state.ouraSuppressedKeys,['2026-12-23|oura_walking']);
});

test('health checks do not require an authentication secret or read user data',()=>{
 const script=fs.readFileSync(path.join(root,'scripts/supabase-health.mjs'),'utf8');
 const workflow=fs.readFileSync(path.join(root,'.github/workflows/smoke.yml'),'utf8');
 assert.match(workflow,/^\s{2}service-health:/m);
 assert.match(workflow,/node scripts\/supabase-health\.mjs/);
 assert.match(script,/\/auth\/v1\/health/);
 assert.match(script,/\/rest\/v1\//);
 assert.doesNotMatch(script,/service_role|secretKey|select=\*/);
 assert.match(script,/--config-only/);
});


test('unreflected day detector respects step threshold, cancellations and 30-day window',()=>{
 const data={'2026-12-21':{steps:11368},'2026-12-23':{steps:11604},
  '2026-12-24':{steps:7798},'2026-11-01':{steps:13000}};
 const checks={'2026-12-21':{oura_walking:true}};
 assert.deepEqual(Array.from(w.HabitQuestOuraSteps.pendingWalkingDays(data,checks,[],'2026-12-25')),['2026-12-23']);
 assert.equal(w.HabitQuestOuraSteps.pendingWalkingDays(data,checks,['2026-12-23|oura_walking'],'2026-12-25').length,0);
 assert.equal(w.HabitQuestOuraSteps.pendingWalkingDays(data,checks,[],'not a date').length,0);
});

test('home walking history differentiates step achievement from saved checks',()=>{
 assert.match(source,/id="stepsSyncNotice"/);
 assert.match(source,/pendingWalkingDays\(state\.ouraData,state\.checks,state\.ouraSuppressedKeys,day\)/);
 assert.match(source,/歩数達成・未反映/);
 assert.match(source,/クラウド同期が保留中/);
});

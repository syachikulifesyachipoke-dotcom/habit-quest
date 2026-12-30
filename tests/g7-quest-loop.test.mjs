import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const src=fs.readFileSync(path.join(root,'daily-adventure.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const css=fs.readFileSync(path.join(root,'g6-gameplay.css'),'utf8');
const ctx={window:{}};
vm.runInNewContext(src,ctx);
const {questSnapshot,QUEST_MINUTES}=ctx.window.HabitQuestDailyAdventure;
const today='2026-11-30';
const start=Date.parse(today+'T08:00:00+09:00');
const study={id:'study',name:'学習する',target:5};
const read={id:'read',name:'読書',target:4};
const auto={id:'oura_walking',name:'歩く',ouraTrackingOnly:true};
const wake={id:'wake',name:'起床'};
const base=extra=>({
 today,now:start,habits:[study,read,auto,wake],checks:{},recommendedId:'study',
 activeOn:()=>true,archived:()=>false,...extra
});

test('G7 offers manual, active, unfinished habits only',()=>{
 const s=questSnapshot(base());
 assert.equal(s.phase,'choose');
 assert.deepEqual(Array.from(s.choices,x=>x.id),['study','read']);
 assert.equal(s.selectedId,'study');
});

test('user-selected habit overrides focus but cannot choose already checked Oura item',()=>{
 const s=questSnapshot(base({selectedId:'read'}));
 assert.equal(s.selectedId,'read');
 const ignored=questSnapshot(base({selectedId:'oura_walking'}));
 assert.equal(ignored.selectedId,'study');
});

test('archived and inactive habits are never suggested',()=>{
 const s=questSnapshot(base({
  archived:h=>h.id==='study',activeOn:h=>h.id!=='read'
 }));
 assert.equal(s.phase,'empty');
 assert.equal(s.choices.length,0);
});

test('recording a start does not alter habit completion, XP or saved state',()=>{
 const checks={};
 const s=questSnapshot(base({checks,session:{day:today,habitId:'study',minutes:5,startedAt:start}}));
 assert.equal(s.phase,'active');
 assert.deepEqual(checks,{});
 assert.equal(s.timeLeftSeconds,300);
 assert.equal(s.progress,0);
});

test('countdown survives refresh and uses wall time, never auto awards completion',()=>{
 const session={day:today,habitId:'study',minutes:10,startedAt:start};
 const a=questSnapshot(base({session,now:start+125000}));
 assert.equal(a.phase,'active');
 assert.equal(a.timeLeftSeconds,475);
 const b=questSnapshot(base({session,now:start+11*60000}));
 assert.equal(b.phase,'active');
 assert.equal(b.timeLeftSeconds,0);
 assert.equal(b.progress,100);
 assert.equal(b.expired,true);
});

test('completion is derived solely from canonical checked records',()=>{
 const session={day:today,habitId:'study',minutes:5,startedAt:start};
 const completed=questSnapshot(base({session,checks:{[today]:{study:true}}}));
 assert.equal(completed.phase,'completed');
 const undone=questSnapshot(base({session,checks:{[today]:{study:false}}}));
 assert.equal(undone.phase,'active');
});

test('other habit completion does not complete an active quest',()=>{
 const session={day:today,habitId:'study',minutes:5,startedAt:start};
 const model=questSnapshot(base({session,checks:{[today]:{read:true}}}));
 assert.equal(model.phase,'active');
 assert.deepEqual(Array.from(model.choices,x=>x.id),['study']);
});

test('stale, future, invalid-duration, or archived sessions cannot carry into another day',()=>{
 const examples=[
  {day:'2026-11-29',habitId:'study',minutes:5,startedAt:start},
  {day:today,habitId:'study',minutes:20,startedAt:start},
  {day:today,habitId:'study',minutes:5,startedAt:start+65000},
  {day:today,habitId:'oura_walking',minutes:5,startedAt:start}
 ];
 for(const session of examples)assert.equal(questSnapshot(base({session})).phase,'choose');
 assert.equal(questSnapshot(base({session:{day:today,habitId:'study',minutes:5,startedAt:start},
  archived:h=>h.id==='study'})).phase,'choose');
});

test('all manual checks complete is not a forced new session',()=>{
 const checks={[today]:{study:true,read:true}};
 const model=questSnapshot(base({checks}));
 assert.equal(model.phase,'done');
 assert.equal(model.choices.length,0);
 assert.equal(model.habitId,null);
});

test('a fresh day has no inherited quest and has its own unchecked habits',()=>{
 const session={day:today,habitId:'study',minutes:5,startedAt:start};
 const next=questSnapshot(base({today:'2026-12-01',session,now:start+86400000}));
 assert.equal(next.phase,'choose');
 assert.equal(next.selectedId,'study');
});

test('G7 only supports bounded, opt-in timeboxes',()=>{
 assert.deepEqual(Array.from(QUEST_MINUTES),[5,10,25]);
});

test('UI starts from intention and uses the existing check button, not extra reward writes',()=>{
 for(const id of ['questPanel','questHabitChoice','questMinutes','questStart',
   'questFinish','questCancel','questNext','questBossHp','questCountdown','questImpact']){
  assert.match(html,new RegExp('id="'+id+'"'));
 }
 assert.match(html,/button\.click\(\);\s*\n \};\s*\n setInterval\(tickQuestClock/);
 assert.match(html,/function questSessionKey\(\)\{return KEY\+'-g7-quest-'\+\(cloud\.user\?\.id\|\|'guest'\)\}/);
 assert.match(html,/flashQuestImpact\(/);
 assert.match(html,/renderQuestLoop\(today,renderDailyAdventure\(today\)\)/);
 assert.ok(html.indexOf('id="habitCheckPanel"')<html.indexOf('id="questPanel"'),'primary check must precede optional quest');
 assert.match(html, /<details class="home-disclosure" id="questDisclosure">/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(sw,/const CACHE="habit-quest-offline-v\d+-[a-z0-9-]+"/,'cache name must stay versioned');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import '../ai-review.js';
import '../reminder-calendar.js';
const api=globalThis.HabitQuestAIReview;
const reminder=globalThis.HabitQuestReminder;
const date='2026-12-29';
const time=(s)=>Date.parse(date+'T'+s+':00+09:00');
const row=(slot,extra={})=>({review_date:date,slot,coverage:'retrieved',action_codes:['exam_speed'],action_statuses:['todo'],done_codes:[],confirmed_at:null,...extra});
test('review boundary uses JST and three slots; future reports never show',()=>{
 let s=api.snapshot([row(9),row(12),row(17)],time('08:59'));
 assert.equal(s.pending.length,0);assert.deepEqual(s.today.map(t=>t.due),[false,false,false]);
 s=api.snapshot([row(9),row(12),row(17)],time('12:00'));
 assert.deepEqual(s.pending.map(r=>r.slot),[12,9]);
 s=api.snapshot([row(9),row(12),row(17)],time('17:00'));
 assert.deepEqual(s.pending.map(r=>r.slot),[17,12,9]);
 assert.equal(api.japan(Date.parse('2026-12-28T15:00:00Z')).day,date);
});
test('unread selection excludes confirmed rows and sorts previous day',()=>{
 const older=row(17,{review_date:'2026-12-28'});
 const s=api.snapshot([older,row(9),row(12,{confirmed_at:'yes'})],time('17:00'));
 assert.deepEqual(s.pending.map(r=>r.review_date+'-'+r.slot),[date+'-9','2026-12-28-17']);
});
test('allowlist rejects unknown item, malformed status, mismatched arrays, duplicates, unavailable with items',()=>{
 for(const r of [row(9,{action_codes:['private raw text']}),row(9,{action_statuses:['bad']}),row(9,{action_statuses:[]}),row(9,{action_codes:['exam_speed','exam_speed'],action_statuses:['todo','todo']}),row(9,{coverage:'unavailable'}),row(9,{done_codes:['reading']})])assert.equal(api.validRow(r),false);
 assert.equal(api.validRow(row(9,{coverage:'unavailable',action_codes:[],action_statuses:[]})),true);
});
test('calendar has three distinct recurring events, JST, notifications and URL',()=>{
 const c=reminder.reviewCalendarFile(time('08:00'));
 assert.equal((c.match(/BEGIN:VEVENT/g)||[]).length,3);
 assert.equal((c.match(/BEGIN:VALARM/g)||[]).length,3);
 assert.equal((c.match(/RRULE:FREQ=DAILY/g)||[]).length,3);
 for(const t of ['090000','120000','170000'])assert.ok(c.includes('DTSTART;TZID=Asia/Tokyo:20261229T'+t));
 assert.ok(c.includes('UID:habit-quest-review-0900'));
 const later=reminder.reviewCalendarFile(time('10:00'));
 assert.ok(later.includes('DTSTART;TZID=Asia/Tokyo:20261230T090000'));
});
class Element {
 constructor(tag='div'){this.tagName=tag;this.children=[];this.attrs={};this.dataset={};this.textContent='';}
 append(...x){this.children.push(...x);}
 replaceChildren(...x){this.children=x;}
 setAttribute(k,v){this.attrs[k]=v;}
 querySelector(k){return this.elements[k.slice(1)];}
}
function makeDOM(){
 const panel=new Element();panel.elements={};
 for(const id of ['aiReviewNotice','aiReviewSlots','aiReviewBody','aiReviewHistory','aiReviewRefresh'])panel.elements[id]=new Element();
 return {panel,doc:{createElement:(t)=>new Element(t)}};
}
test('controller reads owner only, opens latest pending and clears on logout',async()=>{
 const {panel,doc}=makeDOM();let user={id:'owner'},actual=null;
 const chain={select(){return this},eq(k,v){actual=[k,v];return this},gte(){return this},order(){return this},limit(){return Promise.resolve({data:[row(9),row(12)],error:null})}};
 const control=api.createController({root:panel,doc,getUser:()=>user,getClient:()=>({from:n=>{assert.equal(n,'hq_ai_reviews');return chain}}),now:()=>time('12:30')});
 await control.refresh(true);
 assert.deepEqual(actual,['user_id','owner']);
 assert.equal(panel.elements.aiReviewNotice.textContent,'2件の未確認レビュー');
 assert.match(panel.elements.aiReviewBody.children[0].textContent,/12:00/);
 user=null;control.render();
 assert.equal(panel.elements.aiReviewBody.children.length,0);
 assert.equal(panel.elements.aiReviewNotice.textContent,'ログインするとレビューを確認できます');
});
test('stale network response from previous account cannot render',async()=>{
 const {panel,doc}=makeDOM();let user={id:'old'},resolve;
 const chain={select(){return this},eq(){return this},gte(){return this},order(){return this},limit(){return new Promise(r=>resolve=r)}};
 const ctrl=api.createController({root:panel,doc,getUser:()=>user,getClient:()=>({from:()=>chain}),now:()=>time('12:30')});
 const first=ctrl.refresh(true);
 user=null;ctrl.render();resolve({data:[row(9)],error:null});await first;
 assert.equal(panel.elements.aiReviewBody.children.length,0);
});

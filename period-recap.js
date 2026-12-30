/* Closed calendar period summaries. Read-only: never modify habit or reward state. */
(function(root){
 'use strict';
 const DAY=86400000;
 function valid(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
  Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s}
 const date=s=>new Date(s+'T12:00:00Z');
 const key=d=>d.toISOString().slice(0,10);
 const shift=(s,n)=>key(new Date(date(s).getTime()+n*DAY));
 function period(today,kind,offset=0){
  if(!valid(today)||!['week','month'].includes(kind)||!Number.isSafeInteger(offset)||offset<0||offset>12000)return null;
  let start,end;
  const d=date(today);
  if(kind==='week'){
   const monday=shift(today,-((d.getUTCDay()+6)%7));
   start=shift(monday,-7*(offset+1));end=shift(start,6);
  }else{
   const current=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-offset,1,12));
   end=key(new Date(current.getTime()-DAY));
   current.setUTCMonth(current.getUTCMonth()-1);start=key(current);
  }
  const days=Array.from({length:Math.round((date(end)-date(start))/DAY)+1},(_,i)=>shift(start,i));
  return {kind,start,end,days,id:kind+':'+start};
 }
 function pending(today,firstDay,seen={}){
  if(!valid(firstDay))return [];
  return ['week','month'].map(kind=>period(today,kind)).filter(p=>p&&p.end>=firstDay&&
   (!valid(seen[p.kind])||seen[p.kind]<p.start));
 }
 // Confirmed consecutive calendar days, not a count within the selected period.
 // A missing/unchecked or inactive day breaks the confirmed sequence.
 // Only the live tracker may give today a grace day while recording is ongoing.
 function habitStreak({habit,checks,end,activeOn,graceToday=false}){
  if(!habit||!valid(end)||!checks||typeof activeOn!=='function')return 0;
  const done=day=>activeOn(habit,day)&&checks[day]?.[habit.id]===true;
  let day=end,count=0;
  if(graceToday&&activeOn(habit,end)&&!done(end))day=shift(end,-1);
  while(count<20000&&valid(day)&&done(day)){count++;day=shift(day,-1)}
  return count;
 }
 // Record and observed-day counts are deliberately distinct from weekly mission goals.
 function summarize({period:p,habits,checks,activeOn,groupFor,isMissing,weekly,stepsFor}){
  if(!p)return null;
  const groups=['investment','wellbeing','exercise','other'].map(id=>({id,days:0,checks:0}));
  const byGroup=new Map(groups.map(g=>[g.id,g]));
  const rows=[];
  const allDays=new Set();
  const groupDays=new Map(groups.map(g=>[g.id,new Set()]));
  for(const h of habits){
   const g=byGroup.get(groupFor(h))||byGroup.get('other');
   let done=0,observed=0,missing=0;
   for(const day of p.days){
    if(!activeOn(h,day))continue;
    const yes=checks[day]?.[h.id]===true;
    if(!yes&&isMissing(day,h.id)){missing++;continue}
    observed++;
    if(yes){done++;allDays.add(day);groupDays.get(g.id).add(day);g.checks++}
   }
   if(observed+missing)rows.push({id:h.id,name:h.name,group:g.id,done,observed,missing,streak:habitStreak({habit:h,checks,end:p.end,activeOn})});
  }
  for(const g of groups)g.days=groupDays.get(g.id).size;
  const weeks=p.days.filter(day=>date(day).getUTCDay()===0).map(day=>{
   const start=shift(day,-6);
   const w=weekly(start);
   return {start,...w};
  });
  const steps=p.days.map(stepsFor).filter(n=>Number.isFinite(n)&&n>=0);
  return {period:p,days:allDays.size,checks:rows.reduce((a,h)=>a+h.done,0),
   missing:rows.reduce((a,h)=>a+h.missing,0),groups,rows,weeks,
   steps:{observed:steps.length,achieved:steps.filter(n=>n>8000).length}};
 }
 root.HabitQuestPeriodRecap=Object.freeze({period,pending,summarize,valid,habitStreak});
})(typeof window==='undefined'?globalThis:window);

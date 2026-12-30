(function(root){
 'use strict';
 const categories=Object.freeze({work:'仕事',learning:'学習',personal:'生活',research:'調査',errand:'用事',idea:'アイデア',other:'その他'});
 const priorities=Object.freeze({high:'高',normal:'通常',low:'低'});
 const statuses=Object.freeze({open:'未完了',done:'完了',archived:'保留'});
 const day=(now=Date.now())=>new Date(new Date(now).getTime()+9*3600000).toISOString().slice(0,10);
 const cleanTitle=x=>String(x??'').trim().replace(/\s+/g,' ');
 function valid(t){return !!(t&&typeof t.id==='string'&&typeof t.title==='string'&&Object.hasOwn(categories,t.category)&&Object.hasOwn(priorities,t.priority)&&Object.hasOwn(statuses,t.status))}
 function groups(rows,view='open',now=Date.now()){
  const today=day(now),rank={high:0,normal:1,low:2};
  const sorted=rows.filter(valid).sort((a,b)=>(a.due_date??'9999-12-31').localeCompare(b.due_date??'9999-12-31')||rank[a.priority]-rank[b.priority]||String(b.created_at).localeCompare(String(a.created_at)));
  if(view==='done')return [{label:'完了したタスク',items:sorted.filter(x=>x.status==='done')}];
  if(view==='archived')return [{label:'保留中',items:sorted.filter(x=>x.status==='archived')}];
  const open=sorted.filter(x=>x.status==='open');
  return [{label:'期限超過',items:open.filter(x=>x.due_date&&x.due_date<today)},{label:'今日',items:open.filter(x=>x.due_date===today)},{label:'今後',items:open.filter(x=>x.due_date&&x.due_date>today)},{label:'期限なし',items:open.filter(x=>!x.due_date)}].filter(g=>g.items.length);
 }
 function counts(rows,now=Date.now()){
  const d=day(now),open=rows.filter(x=>x.status==='open');
  return {open:open.length,due:open.filter(x=>x.due_date&&x.due_date<=d).length,done:rows.filter(x=>x.status==='done').length,archived:rows.filter(x=>x.status==='archived').length};
 }
 root.SecretaryCore=Object.freeze({categories,priorities,statuses,day,cleanTitle,valid,groups,counts});
})(typeof window==='undefined'?globalThis:window);

/* Private, independently synced scheduled AI action review. */
(function(root){
 'use strict';
 const slots=[9,12,17];
 const headings={9:'朝の作戦会議',12:'午前の振り返り',17:'進捗レビュー'};
 const labels=Object.freeze({exam_research:'試験の知識・戦略を深掘り',exam_slides:'プレゼン資料を改善',exam_speed:'速答トレーニング',exam_filler:'フィラー対策',exam_answer:'個別回答を深掘り',exam_keywords:'キーフレーズを想起',exam_mock:'通し模擬面接',work_followup:'業務の次の行動を確認',work_research:'業務の調査を進める',private_check:'個人的な確認事項を進める',household:'生活の用事を進める',personal_research:'気になることを調査',movie_review:'映画の候補・評価を確認',reading:'読書・本の候補を確認',exercise:'運動の実施を確認',learning:'学習を進める',decision:'未決の判断を整理',task_followup:'未完了の行動を確認',reflection:'学び・気づきを整理',admin:'手続きを進める'});
 const statuses=Object.freeze({todo:'未着手',in_progress:'進行中',done:'完了報告あり',hold:'保留',unknown:'未確認'});
 const key=r=>r.review_date+'/'+String(r.slot).padStart(2,'0');
 function japan(now=Date.now()){
  const n=new Date(new Date(now).getTime()+9*3600000);
  return {day:n.toISOString().slice(0,10),hour:n.getUTCHours()};
 }
 function dayBefore(day,n=7){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10)}
 function validRow(r){
  return r && /^\d{4}-\d{2}-\d{2}$/.test(r.review_date)&&slots.includes(r.slot)&&['retrieved','unavailable'].includes(r.coverage)&&Array.isArray(r.action_codes)&&Array.isArray(r.action_statuses)&&r.action_codes.length===r.action_statuses.length&&r.action_codes.length<=3&&new Set(r.action_codes).size===r.action_codes.length&&r.action_codes.every(c=>Object.hasOwn(labels,c))&&r.action_statuses.every(s=>Object.hasOwn(statuses,s))&&Array.isArray(r.done_codes)&&r.done_codes.every(c=>r.action_codes.includes(c))&&(r.coverage!=='unavailable'||r.action_codes.length===0);
 }
 function snapshot(rows,now){
  const {day,hour}=japan(now);
  const reports=rows.filter(validRow).filter(r=>r.review_date<=day&&(r.review_date!==day||r.slot<=hour)).sort((a,b)=>key(b).localeCompare(key(a)));
  const pending=reports.filter(r=>!r.confirmed_at);
  return {day,hour,reports,pending,today:slots.map(slot=>({slot,report:reports.find(r=>r.review_date===day&&r.slot===slot)||null,due:hour>=slot}))};
 }
 function createController({getClient,getUser,root:panel,now=()=>Date.now(),doc=document}){
  const find=id=>panel.querySelector('#'+id);
  const button=(text,fn,cls='')=>{const b=doc.createElement('button');b.type='button';b.textContent=text;b.className=cls;b.onclick=fn;return b};
  const el=(tag,text,cls='')=>{const x=doc.createElement(tag);x.textContent=text;x.className=cls;return x};
  let owner=null,rows=[],selected=null,err='',loaded=false,fetching=false,version=0,lastAttempt=0,busy=false,initial=false;
  function reset(id){owner=id;rows=[];selected=null;err='';loaded=false;fetching=false;lastAttempt=0;busy=false;version++;initial=false;}
  function render(){
   const active=getUser()?.id||null;
   if(active!==owner)reset(active);
   const target=find('aiReviewSlots'),body=find('aiReviewBody'),history=find('aiReviewHistory');
   target.replaceChildren();body.replaceChildren();history.replaceChildren();
   const s=snapshot(rows,now());
   if(!owner){find('aiReviewNotice').textContent='ログインするとレビューを確認できます';return;}
   find('aiReviewNotice').textContent=err?err:!loaded?'レビューを取得しています…':s.pending.length?s.pending.length+'件の未確認レビュー':'9時・12時・17時のレビュー';
   for(const t of s.today){
    const b=button(String(t.slot).padStart(2,'0')+':00',()=>{selected=t.report?key(t.report):null;render()},'ai-review-slot');
    const sub=el('small',t.report?(t.report.confirmed_at?'確認済み':'未確認'):t.due?'配信待ち':'予定');
    b.append(sub);b.disabled=!t.report;
    b.setAttribute('aria-pressed',String(!!t.report&&key(t.report)===selected));
    if(t.report&&!t.report.confirmed_at)b.dataset.unread='true';
    target.append(b);
   }
   const current=s.reports.find(r=>key(r)===selected);
   if(current){
    body.append(el('h3',current.review_date.replaceAll('-','/')+' '+current.slot+':00｜'+headings[current.slot],'ai-review-heading'));
    if(current.coverage==='unavailable')body.append(el('p','会話を取得できませんでした。内容や完了は推測していません。','ai-review-note'));
    else if(!current.action_codes.length)body.append(el('p','今回の検索では連携対象の行動項目は見つかりませんでした。','ai-review-note'));
    current.action_codes.forEach((code,i)=>{
     const row=el('div','','ai-review-row'),left=el('div','');
     const manual=current.done_codes.includes(code),reported=current.action_statuses[i]==='done';
     left.append(el('strong',labels[code]),el('small',manual?'自分で完了済み':statuses[current.action_statuses[i]]));
     row.append(left);
     if(!reported||manual){
      const b=button(manual?'取消':'完了',()=>void markDone(current,code,!manual),'ai-review-action');
      b.disabled=busy;row.append(b);
     }
     body.append(row);
    });
    body.append(el('p','会話全体の網羅性は保証されません。詳細な回答・個人情報はChatGPT側で確認してください。','ai-review-note'));
    if(!current.confirmed_at){
     const b=button('確認した',()=>void acknowledge(current),'ai-review-confirm');
     b.disabled=busy;body.append(b);
    }else body.append(el('p','確認済み','ai-review-note'));
    body.append(button('閉じる',()=>{selected=null;render()},'ai-review-close'));
   }
   const older=s.reports.filter(r=>r.review_date!==s.day);
   if(older.length){
    history.append(el('small','過去7日間'));
    older.forEach(r=>{const b=button(r.review_date.slice(5).replace('-','/')+' '+r.slot+':00 '+(r.confirmed_at?'確認済':'未確認'),()=>{selected=key(r);render()},'ai-review-history-button');history.append(b)});
   }
  }
  async function refresh(force=false){
   const active=getUser()?.id||null;
   if(active!==owner)reset(active);
   if(!owner||!getClient()){render();return}
   if(!force&&(fetching||now()-lastAttempt<55000)){render();return}
   const seq=++version;fetching=true;lastAttempt=now();const id=owner;
   try{
    const {data,error}=await getClient().from('hq_ai_reviews').select('review_date,slot,generated_at,coverage,action_codes,action_statuses,done_codes,confirmed_at').eq('user_id',id).gte('review_date',dayBefore(japan(now()).day,6)).order('review_date',{ascending:false}).order('slot',{ascending:false}).limit(21);
    if(seq!==version||getUser()?.id!==id)return;
    if(error)throw error;
    const oldPending=new Set(snapshot(rows,now()).pending.map(key));
    rows=(Array.isArray(data)?data:[]).filter(validRow);
    const s=snapshot(rows,now()),next=s.pending.find(r=>!oldPending.has(key(r)));
    if(next||(!initial&&s.pending.length))selected=key(next||s.pending[0]);
    if(selected&&!s.reports.some(r=>key(r)===selected))selected=null;
    initial=true;loaded=true;err='';
   }catch(_){if(seq===version)err='レビューを取得できません。再読み込みしてください';}
   finally{if(seq===version){fetching=false;render()}}
  }
  async function acknowledge(r){
   if(busy||!owner||!getClient()||r.confirmed_at)return;
   const id=owner;busy=true;render();
   try{
    const {data,error}=await getClient().from('hq_ai_reviews').update({confirmed_at:new Date(now()).toISOString()}).eq('user_id',id).eq('review_date',r.review_date).eq('slot',r.slot).is('confirmed_at',null).select('slot');
    if(getUser()?.id!==id)return;
    if(error||!Array.isArray(data))throw Error('ack');
    // Already confirmed by a second device is also safe; re-fetch is authoritative.
    selected=null;await refresh(true);
    if(!selected)selected=snapshot(rows,now()).pending[0]?key(snapshot(rows,now()).pending[0]):null;
   }catch(_){if(getUser()?.id===id)err='確認状態を保存できませんでした。';}
   finally{if(getUser()?.id===id){busy=false;render()}}
  }
  async function markDone(r,code,value){
   if(busy||!owner||!getClient()||!r.action_codes.includes(code))return;
   const id=owner;busy=true;render();
   try{
    const {data,error}=await getClient().rpc('hq_ai_review_set_done',{p_date:r.review_date,p_slot:r.slot,p_code:code,p_done:value});
    if(getUser()?.id!==id)return;
    if(error||data!==true)throw Error('update');
    await refresh(true);
   }catch(_){if(getUser()?.id===id)err='完了状態を保存できませんでした。';}
   finally{if(getUser()?.id===id){busy=false;render()}}
  }
  find('aiReviewRefresh').onclick=()=>void refresh(true);
  render();
  return Object.freeze({refresh,render});
 }
 root.HabitQuestAIReview=Object.freeze({slots,headings,labels,statuses,japan,dayBefore,validRow,snapshot,createController});
})(typeof window==='undefined'?globalThis:window);

(function(){
 'use strict';
 const $=id=>document.getElementById(id),c=window.SecretaryCore;
 const instructions="通常チャットで私が冒頭で「タスク」「タスク登録」「タスク追加」等に続けて実行事項を明示したら、AI INBOXに登録する。例示・相談だけは登録しない。件名を160字以内の具体的な行動に整理（機密・認証情報・健康詳細などは保存せず必要なら抽象化）、期限は明示時のみ日本時間の日付、分類はwork/learning/personal/research/errand/idea/other、優先度はhigh/normal/low（既定normal）。Supabase接続済みプロジェクト kpiqktibvzymgzwxiajv の execute_sql を使い、SELECT * FROM ai_secretary_private.capture_task('件名',NULL,'other','normal','YYYY-MM-DD'::date,'chat'); を実行（NULLは期限未指定、日付にJST発言日、SQL文字列中の一重引用符は二重化）。実際のresultがcreatedなら「登録済み」、existsなら「登録済み（重複）」と短く返す。SQLが使えない・失敗した場合は「未登録。定時取り込みで確認」と正直に返し成功を偽らない。データは本人のタスクのみ。他のチャットやアプリの情報は勝手に転送しない。";
 $('instructions').value=instructions;
 for(const [v,l] of Object.entries(c.categories))$('category').append(new Option(l,v));
 for(const [v,l] of Object.entries(c.priorities))$('priority').append(new Option(l,v));
 const config=window.HABIT_QUEST_CLOUD;
 const client=(config&&window.supabase)?window.supabase.createClient(config.url,config.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}}):null;
 let user=null,rows=[],view='open',version=0,editing=null,loading=false,loaded=false,lastLoaded=0;
 function notice(t=''){$('notice').textContent=t;}
 function node(tag,text,cls){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el;}
 function btn(text,fn,cls){const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;}
 function setUser(next){
  if(user?.id!==next?.id){user=next;rows=[];version++;loaded=false;lastLoaded=0;loading=false;view='open';$('sync-status').textContent='取り込み状況を確認中…';if($('edit').open)$('edit').close();}
  $('login').hidden=!!user;$('workspace').hidden=!user;$('refresh').hidden=!user;$('password').value='';
  if(user){render();void refresh(true);}
 }
 function render(){
  if(!user)return;
  const counts=c.counts(rows),list=$('list');
  $('count-open').textContent=loaded?counts.open:'—';$('count-due').textContent=loaded?counts.due:'—';$('count-done').textContent=loaded?counts.done:'—';
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
  list.replaceChildren();
  if(!loaded){list.append(node('div',loading?'タスクを取得しています…':'タスクを取得できません。「更新」を押してください。','empty'));return;}
  const gs=c.groups(rows,view);
  if(!gs.some(g=>g.items.length)){list.append(node('div',view==='open'?'まだタスクはありません。ChatGPTで「タスク登録、〇〇する」と話すか、＋追加から登録できます。':view==='done'?'完了したタスクはありません。':'保留中のタスクはありません。','empty'));return;}
  for(const group of gs){
   if(!group.items.length)continue;
   const section=node('section','','group');section.append(node('h3',group.label+' · '+group.items.length));
   for(const task of group.items){
    const card=node('article','','task'),done=task.status==='done';
    const check=btn(done?'✓':'',()=>void change(task,{status:done?'open':'done'}),'task-check'+(done?' done':''));
    check.setAttribute('aria-label',done?'未完了に戻す':'完了にする');card.append(check);
    const content=node('div','','task-copy'),title=node('p',task.title,'task-title'+(done?' done-title':''));content.append(title);
    const meta=node('div','','meta');
    meta.append(node('span',c.categories[task.category],'tag'));
    if(task.priority==='high')meta.append(node('span','優先度：高','tag high'));
    if(task.priority==='low')meta.append(node('span','優先度：低','tag'));
    if(task.due_date)meta.append(node('span',task.due_date.replaceAll('-','/'),'tag'+(task.status==='open'&&task.due_date<c.day()?' overdue':'')));
    else meta.append(node('span','期限なし','tag'));
    meta.append(node('span',task.source==='manual'?'手動':task.source==='recovered'?'定時取込':'ChatGPT','tag'));content.append(meta);card.append(content);
    const tools=node('div','','task-tools');tools.append(btn('編集',()=>openEditor(task)));
    tools.append(btn(task.status==='archived'?'再開':'保留',()=>void change(task,{status:task.status==='archived'?'open':'archived'})));card.append(tools);
    section.append(card);
   }list.append(section);
  }
 }
 async function refresh(force=false){
  if(!user||!client||(!force&&(loading||Date.now()-lastLoaded<25000)))return;
  const id=user.id,seq=++version;loading=true;render();
  const result=[];
  try{
   for(let offset=0; ;offset+=100){
    const {data,error}=await client.from('ai_secretary_tasks').select('id,title,category,priority,due_date,status,source,created_at,updated_at,completed_at').eq('user_id',id).order('created_at',{ascending:false}).range(offset,offset+99);
    if(seq!==version||user?.id!==id)return;
    if(error)throw error;
    result.push(...(data||[]));if((data||[]).length<100)break;
   }
   rows=result.filter(c.valid);loaded=true;lastLoaded=Date.now();notice();
   const {data,error}=await client.from('ai_secretary_sync').select('run_date,slot,outcome,created_count,generated_at').eq('user_id',id).order('run_date',{ascending:false}).order('slot',{ascending:false}).limit(1);
   if(seq!==version||user?.id!==id)return;
   if(error)$('sync-status').textContent='定時取り込み状況を確認できません';
   else if(!data?.length)$('sync-status').textContent='定時取り込み：初回実行待ち';
   else {const x=data[0];$('sync-status').textContent='最終定時取り込み：'+x.run_date.replaceAll('-','/')+' '+x.slot+':00 · '+(x.outcome==='unavailable'?'会話検索未取得':x.created_count+'件登録');}
  }catch(_){if(seq===version)notice('同期できませんでした。接続を確認して更新してください。');}
  finally{if(seq===version){loading=false;render();}}
 }
 async function change(task,patch){
  const id=user?.id;if(!id)return;
  try{
   const {data,error}=await client.from('ai_secretary_tasks').update(patch).eq('id',task.id).eq('user_id',id).select('id').maybeSingle();
   if(user?.id!==id)return;if(error||!data)throw error||Error('conflict');
   await refresh(true);
  }catch(e){notice(e?.code==='23505'?'同じ未完了タスクが既にあります。':'更新できませんでした。');}
 }
 function openEditor(task){
  editing=task||null;$('edit-heading').textContent=task?'タスクを編集':'タスクを追加';$('title').value=task?.title||'';$('due').value=task?.due_date||'';$('category').value=task?.category||'other';$('priority').value=task?.priority||'normal';$('edit-notice').textContent='';$('edit').showModal();$('title').focus();
 }
 $('edit-form').onsubmit=async e=>{
  e.preventDefault();if(!user)return;
  const id=user.id,title=c.cleanTitle($('title').value),patch={title,due_date:$('due').value||null,category:$('category').value,priority:$('priority').value};
  if(!title||title.length>160){$('edit-notice').textContent='タスクは1〜160文字で入力してください。';return;}
  const submit=e.target.querySelector('[type=submit]');submit.disabled=true;
  try{
   const query=editing?client.from('ai_secretary_tasks').update(patch).eq('id',editing.id).eq('user_id',id):client.from('ai_secretary_tasks').insert(patch);
   const {data,error}=await query.select('id').maybeSingle();if(user?.id!==id)return;
   if(error||!data)throw error||Error('save');$('edit').close();await refresh(true);
  }catch(err){$('edit-notice').textContent=err?.code==='23505'?'同じ未完了タスクが既にあります。':'保存できませんでした。再度お試しください。';}
  finally{submit.disabled=false;}
 };
 $('add').onclick=()=>openEditor(null);$('close-edit').onclick=()=>$('edit').close();
 $('refresh').onclick=()=>void refresh(true);
 $('setup').onclick=()=>$('setup-dialog').showModal();$('close-setup').onclick=()=>$('setup-dialog').close();
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(instructions);$('copy').textContent='コピーしました';}catch(_){$('instructions').select();$('copy').textContent='選択しました。コピーしてください';}};
 document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{view=b.dataset.view;render();});
 $('logout').onclick=async()=>{if(client){await client.auth.signOut({scope:'local'});setUser(null);}};
 $('login-form').onsubmit=async e=>{
  e.preventDefault();if(!client)return;const btn=e.target.querySelector('[type=submit]');btn.disabled=true;
  try{const {data,error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;setUser(data.user);notice();}
  catch(_){notice('ログインできません。メールアドレス・パスワードを確認してください。');}
  finally{btn.disabled=false;}
 };
 if(!client){notice('接続ライブラリを読み込めません。再読み込みしてください。');return;}
 client.auth.onAuthStateChange((_event,session)=>setTimeout(()=>setUser(session?.user||null),0));
 client.auth.getSession().then(({data,error})=>{if(error)notice('セッションを確認できません。');setUser(data?.session?.user||null);});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh(true);});
 window.addEventListener('online',()=>void refresh(true));
 setInterval(()=>{if(document.visibilityState==='visible')void refresh();},30000);
 if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
})();

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const binary=['google-chrome','google-chrome-stable','chromium','chromium-browser']
 .map(x=>spawnSync('which',[x],{encoding:'utf8'})).find(x=>x.status===0)?.stdout.trim();
const prelude=`<script>
(()=>{
 const mode=new URLSearchParams(location.search).get('mode');
 const NativeDate=Date;
 const now=NativeDate.parse((mode==='next'?'2027-03-08':'2027-03-01')+'T08:00:00+09:00');
 window.Date=class extends NativeDate{
  constructor(...args){super(...(args.length?args:[now]))}
  static now(){return now}
 };
 if(!localStorage.getItem('habit-quest-v1'))localStorage.setItem('habit-quest-v1',JSON.stringify({
  xpStartDate:'2027-01-01',ouraTrackingVersion:3,
  habits:[{id:'study',name:'学習',icon:'book',target:7,missionEnabled:true,createdOn:'2027-01-01'},
          {id:'read',name:'読書',icon:'bookopen',target:7,createdOn:'2027-01-01'}],
  checks:{'2027-02-23':{study:true,read:true},'2027-02-28':{study:true}},
  rewardedWeeks:[],avatarImages:{},ouraData:{'2027-02-28':{steps:8001}}
 }));
})();
</script>`;
const verify=`<script>
(async()=>{try{
 await new Promise(r=>setTimeout(r,100));
 const mode=new URLSearchParams(location.search).get('mode'),$=id=>document.getElementById(id);
 const ok=(x,m)=>{if(!x)throw Error(m)};
 const state=localStorage.getItem('habit-quest-v1'),xp=$('totalXp').textContent;
 ok(!$('periodRecap').hidden,'report entry unavailable');
 if(mode==='legacy'){
  ok(document.querySelector('#tracker .habit-streak'),'new HTML cannot render using cached old report JS');
  $('recapToggle').click();
  ok(document.querySelector('.recap-streak')?.textContent.endsWith('日'),'legacy module summary missing streak fallback');
  ok(!$('recapContent').textContent.includes('undefined'),'missing streak value in legacy summary');
 }else if(mode==='first'){
  ok($('recapBody').hidden&&$('periodRecap').dataset.unread==='true','pending summary must be shown without expanding');
  ok($('recapToggle').textContent.includes('2件'),'both pending reports not indicated');
  $('recapToggle').click();
  ok(!$('recapBody').hidden,'pending report not opened on tap');
  ok($('recapRange').textContent==='2027/02/22 〜 2027/02/28','wrong week');
  ok($('recapContent').textContent.includes('3回'),'check count incorrect');
  ok($('recapContent').textContent.includes('2/7日'),'day count incorrect');
  ok($('recapContent').textContent.includes('期末連続'),'streak column missing');
  ok([...$('recapContent').querySelectorAll('.recap-streak')].some(x=>x.textContent==='1日'),'period-end streak incorrect');
  $('recapToggle').click();
  ok($('recapBody').hidden&&$('periodRecap').dataset.unread==='true','closing falsely acknowledged pending report');
  $('recapToggle').click();
  $('recapDone').click();
  ok($('recapBody').hidden&&$('recapToggle').textContent.includes('1件'),'remaining monthly report not indicated');
  $('recapToggle').click();
  ok(!$('recapBody').hidden&&$('recapMonth').getAttribute('aria-pressed')==='true','pending month not opened on tap');
  ok($('recapRange').textContent==='2027/02/01 〜 2027/02/28','wrong month');
  $('recapDone').click();
  ok($('recapBody').hidden,'reports not closed');
  $('recapToggle').click();
  ok(!$('recapBody').hidden,'report history cannot be reopened');
  $('recapOlder').click();
  ok($('recapRange').textContent==='2027/02/15 〜 2027/02/21','older weekly report incorrect');
  $('recapNewer').click();
  ok($('recapRange').textContent==='2027/02/22 〜 2027/02/28','latest weekly report incorrect');
  $('recapDone').click();
  ok($('recapBody').hidden,'read report re-opened unexpectedly');
  const seen=JSON.parse(localStorage.getItem('habit-quest-v1-period-recap-guest'));
  ok(seen.week==='2027-02-22'&&seen.month==='2027-02-01','acknowledgements not independent');
 }else if(mode==='reopen'){
  ok($('recapBody').hidden,'acknowledged report re-opened on reload');
 }else{
  ok($('recapBody').hidden&&$('periodRecap').dataset.unread==='true','new week must indicate unread without expansion');
  $('recapToggle').click();
  ok($('recapRange').textContent==='2027/03/01 〜 2027/03/07','wrong new week');
 }
 ok(state===localStorage.getItem('habit-quest-v1')&&xp===$('totalXp').textContent,'recap mutated habit history or XP');
 document.body.dataset.recapFlow='PASS';
}catch(e){document.body.dataset.recapFlow='FAIL '+e.message}})();
</script>`;
test('Chrome: weekly/monthly rollover, independent acknowledgement, history and XP isolation',{timeout:65000},async t=>{
 if(!binary){if(process.env.CI)assert.fail('No Chrome binary in CI');t.skip('No local Chrome');return}
 const app=fs.readFileSync(path.join(root,'index.html'),'utf8')
  .replace('<script src="./cloud-config.js"></script>',prelude+'<script src="./cloud-config.js"></script>')
  .replace('</body>',verify+'</body>');
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/index.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(new URL(req.url,'http://localhost').searchParams.get('mode')==='legacy'?app.replace('./period-recap.js','./period-recap.js?legacy=1'):app);return}
  if(pathname==='/cloud-config.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end('window.HABIT_QUEST_CLOUD={url:"",anonKey:""};');return}
  if(!/^\/[a-z0-9-]+\.(js|css)$/.test(pathname)||pathname==='/sw.js'){res.writeHead(404);res.end();return}
  const file=path.join(root,pathname.slice(1));
  if(!fs.existsSync(file)){res.writeHead(404);res.end();return}
  res.writeHead(200,{'Content-Type':pathname.endsWith('.css')?'text/css':'text/javascript; charset=utf-8'});let content=fs.readFileSync(file,'utf8');
  if(pathname==='/period-recap.js'&&new URL(req.url,'http://localhost').searchParams.has('legacy'))content=content.replace(',habitStreak});','});').replace(',streak:habitStreak({habit:h,checks,end:p.end,activeOn})','');
  res.end(content);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'habit-recap-'));
 try{
  for(const mode of ['first','reopen','next','legacy']){
   let output='',errors='';
   const p=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run',
    '--disable-background-networking','--user-data-dir='+profile,'--window-size=390,844','--virtual-time-budget=1800','--dump-dom',
    'http://127.0.0.1:'+server.address().port+'/index.html?mode='+mode]);
   p.stdout.on('data',d=>output+=d);p.stderr.on('data',d=>errors+=d);
   const timer=setTimeout(()=>p.kill('SIGKILL'),18000);
   const code=await new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',resolve)});
   clearTimeout(timer);
   assert.equal(code,0,errors.slice(-700));
   assert.equal(output.match(/data-recap-flow="([^"]+)"/)?.[1],'PASS',mode);
  }
 }finally{server.close();fs.rmSync(profile,{recursive:true,force:true,maxRetries:2})}
});

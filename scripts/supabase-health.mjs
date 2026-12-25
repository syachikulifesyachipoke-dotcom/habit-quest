/* Public-service health probe for Habit Quest.
 * No privileged tokens, personal records, writes or new dependencies.
 * A successful check proves service endpoints are reachable, not that the
 * private DB can be queried, a user can sign in or data is synchronized.
 */
import fs from 'node:fs';
import vm from 'node:vm';

function publicConfig(){
 const sandbox={window:{}};
 vm.runInNewContext(fs.readFileSync(new URL('../cloud-config.js',import.meta.url),'utf8'),sandbox,{timeout:1000});
 const config=sandbox.window.HABIT_QUEST_CLOUD;
 if(typeof config?.url!=='string'||!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.url))throw Error('Invalid public Supabase project URL');
 // The key is already publishable in the client, never print it in logs.
 if(typeof config.anonKey!=='string'||config.anonKey.length<20)throw Error('Missing publishable Supabase key');
 return {url:config.url.replace(/\/$/,''),key:config.anonKey};
}
async function probe(label,url,headers,allowed=[200,204]){
 let error;
 for(let i=1;i<=3;i++){
  try{
   const res=await fetch(url,{method:'GET',headers,signal:AbortSignal.timeout(12000),redirect:'error'});
   // Discard response bodies; do not expose any private rows or tokens.
   await res.body?.cancel();
   if(allowed.includes(res.status)){
    console.log(label+': reachable (HTTP '+res.status+(res.status===401||res.status===403?'; authorization required, DB access not verified':'')+')');
    return;
   }
   error=Error(label+': HTTP '+res.status);
  }catch(e){error=Error(label+': request unavailable ('+(e?.name==='TimeoutError'?'timeout':'network error')+')')}
  if(i<3)await new Promise(resolve=>setTimeout(resolve,1500));
 }
 throw error;
}
async function main(){
 const {url,key}=publicConfig();
 if(process.argv.includes('--config-only')){
  console.log('Public Supabase configuration: valid');
  return;
 }
 await probe('Supabase Auth health',url+'/auth/v1/health',{apikey:key,Accept:'application/json'});
 const headers={apikey:key,Accept:'application/json'};
 if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
 // PostgREST's root returns an OpenAPI document without reading private rows.
 // The anon role has no SELECT on user tables; a zero-row query would get 403.
 headers.Accept='application/openapi+json';
 await probe('Supabase Data API gateway',url+'/rest/v1/',headers,[200,204,401,403]);
}
main().catch(error=>{console.error(error.message);process.exitCode=1});

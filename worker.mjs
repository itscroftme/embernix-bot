import {syncRoles} from './roles.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
// One sequential pass at a time. Additive only; no revocation in this phase.
export function startRoleWorker(db,client,guildId){
 const interval=300_000;
 async function pass(){
  let scanned=0,added=0,removed=0,failed=0,skipped=0,cursor=null;
  try{
   const guild=await client.guilds.fetch(guildId);
   for(;;){
    const config=await db.from('discord_integration').select('guild_id').eq('id',true).single();
    if(config.error)throw config.error;
    if(config.data.guild_id!==guildId)break;
    let q=db.from('discord_accounts').select('discord_id').order('discord_id').limit(100);
    if(cursor!==null)q=q.gt('discord_id',cursor);
    const {data,error}=await q;if(error)throw error;
    if(!data.length)break;
    for(const account of data){
     scanned++;
     try{const r=await syncRoles(db,guild,account.discord_id);added+=r.added;removed+=r.removed;failed+=r.failed;}
     catch(e){if(Number(e.code)===10007)skipped++;else{failed++;console.error('Background sync failed:',e.code??e.name);}}
     await sleep(500);
    }
    cursor=data.at(-1).discord_id;
    if(data.length<100)break;
   }
   // Include previously tracked accounts even after unlinking.
   let offset=0;
   for(;;){
    const {data,error}=await db.from('discord_role_grants').select('discord_id').eq('guild_id',guildId).order('discord_id').order('role_id').range(offset,offset+99);if(error)throw error;
    for(const id of new Set(data.map(r=>r.discord_id))){
     const {data:account,error:err}=await db.from('discord_accounts').select('user_id').eq('discord_id',id).maybeSingle();if(err)throw err;if(account)continue;
     try{const r=await syncRoles(db,guild,id);removed+=r.removed;failed+=r.failed;}catch(e){if(Number(e.code)!==10007)failed++;}await sleep(500);
    }
    if(data.length<100)break;offset+=100;
   }
   console.log(`Role worker: ${scanned} checked, ${added} roles added, ${removed} roles removed, ${failed} failures, ${skipped} not in server.`);
  }catch(e){console.error('Role worker pass failed:',e.code??e.name);}
  finally{setTimeout(pass,interval).unref();}
 }
 setTimeout(pass,10000).unref();
}

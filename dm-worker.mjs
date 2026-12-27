import {buildNotification} from './notification-data.mjs';
import {uuid} from './notification-ui.mjs';
const events=new Set(['purchase','registration','review','refund','payment_error']);
export function startDMWorker(db,client,{interval=10000}={}){
 let running=false;
 const queue=()=>db.from('discord_dm_queue');
 async function run(){
 if(running)return; running=true;
 try{
 // Uncertain deliveries are not automatically replayed after a crash.
 const {error:stale}=await queue().update({status:'failed',last_error:'Interrupted delivery; verify Discord before retrying',locked_at:null}).eq('status','processing').lt('locked_at',new Date(Date.now()-900000).toISOString());
 if(stale)throw stale;
 const {data:rows,error}=await queue().select('*').eq('status','pending').lte('available_at',new Date().toISOString()).order('created_at').limit(10);if(error)throw error;
 for(const row of rows??[]){
 const lock=new Date().toISOString();
 const {data:claim,error:ce}=await queue().update({status:'processing',locked_at:lock,attempts:row.attempts+1}).eq('id',row.id).eq('status','pending').select('id').maybeSingle();if(ce)throw ce;if(!claim)continue;
 let result;
 try{
 const {data:s,error:se}=await db.from('discord_dm_settings').select('enabled,recipient_id,events').eq('id',true).maybeSingle();if(se)throw se;
 if(!s?.enabled||s.recipient_id!==row.recipient_id||!s.events?.includes(row.event)||!events.has(row.event))result={status:'skipped',last_error:null};
 else{
 const orderId=String(row.dedupe_key).split(':')[0];
 let duplicate=false;
 if(row.event==='purchase'&&uuid(orderId)){const {data:prior,error:pe}=await queue().select('id').eq('event','purchase').like('dedupe_key',orderId+'%').eq('status','sent').limit(1);if(pe)throw pe;duplicate=!!prior?.length;}
 const payload=duplicate?null:await buildNotification(db,row,{dm:true});
 if(!payload)result={status:'skipped',last_error:null};else{
 const user=await client.users.fetch(row.recipient_id);if(user.bot)throw Object.assign(new Error('Invalid recipient'),{code:'INVALID_RECIPIENT'});
 await user.send({...payload,nonce:row.id.replaceAll('-','').slice(0,25),enforceNonce:true});
 result={status:'sent',sent_at:new Date().toISOString(),last_error:null};}
 }
 }catch(e){const code=String(e.code??e.name??'Delivery error');const permanent=['50007','50278','10013','50035','INVALID_RECIPIENT'].includes(code);result={status:permanent||row.attempts>=4?'failed':'pending',available_at:new Date(Date.now()+Math.min(3600000,30000*2**row.attempts)).toISOString(),last_error:code.slice(0,100)};}
 const {error:ue}=await queue().update({...result,locked_at:null}).eq('id',row.id).eq('status','processing').eq('locked_at',lock);if(ue)console.error('DM delivery status update failed; inspect queue.');
 }
 }catch(e){console.error('DM worker error:',e.code??e.name);}finally{running=false;}
 }
 const timer=setInterval(run,interval);void run();return ()=>clearInterval(timer);
}

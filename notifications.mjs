import {buildNotification} from './notification-data.mjs';
export {ticketText,richText} from './notification-data.mjs';
// Fail closed: explicit role-only visibility, no member or other role grants.
export function privateStaffChannel(channel,roleId){
 const guild=channel.guild; if(!guild||!roleId||channel.type!==0)return false;
 const role=guild.roles.cache.get(roleId); if(!role||role.managed||roleId===guild.id)return false;
 const overwrites=channel.permissionOverwrites.cache;
 if(!overwrites.get(guild.id)?.deny.has('ViewChannel')||!overwrites.get(roleId)?.allow.has('ViewChannel'))return false;
 return [...overwrites.values()].every(o=>!o.allow.has('ViewChannel')||o.id===roleId||o.id===channel.client.user.id);
}
export function startNotificationWorker(db,client,guildId){
 async function run(){try{
 const {data:config,error:ce}=await db.from('discord_integration').select('guild_id').eq('id',true).maybeSingle();if(ce)throw ce;if(config?.guild_id!==guildId)return;
 const {error:stale}=await db.from('discord_notification_queue').update({status:'failed',last_error:'Interrupted delivery; verify Discord before retrying',locked_at:null}).eq('guild_id',guildId).eq('status','processing').lt('locked_at',new Date(Date.now()-900000).toISOString());if(stale)throw stale;
 const {data:rows,error}=await db.from('discord_notification_queue').select('*').eq('guild_id',guildId).eq('status','pending').lte('available_at',new Date().toISOString()).order('created_at').limit(20);if(error)throw error;
 for(const row of rows??[]){
 const {data:claim,error:err}=await db.from('discord_notification_queue').update({status:'processing',locked_at:new Date().toISOString(),attempts:row.attempts+1}).eq('id',row.id).eq('status','pending').select('id').maybeSingle();if(err)throw err;if(!claim)continue;
 let sent=false;let result;
 try{if(row.event==='support_ticket'||row.event==='support_reply'){result={status:'skipped',last_error:null};}else{const {data:setting,error:se}=await db.from('discord_notification_channels').select('*').eq('guild_id',guildId).eq('event',row.event).maybeSingle();if(se)throw se;
 if(!setting?.channel_id)result={status:'skipped',last_error:null};else{
 const channel=await client.channels.fetch(setting.channel_id);if(!channel||channel.guildId!==guildId||![0,5].includes(channel.type))throw Object.assign(new Error('Invalid destination'),{code:'INVALID_DESTINATION'});
 const payload=await buildNotification(db,row,{brandAvatar:client.user.displayAvatarURL({size:128,extension:'webp'}),supportDetail:row.event.startsWith('support_')&&privateStaffChannel(channel,setting.detail_role_id)});
 if(!payload)result={status:'skipped',last_error:null};else{await channel.send({...payload,nonce:row.id.replaceAll('-','').slice(0,25),enforceNonce:true});sent=true;result={status:'sent',sent_at:new Date().toISOString(),last_error:null};}}}
 }catch(e){result={status:['10003','50001','50013','50035','INVALID_DESTINATION'].includes(String(e.code))||row.attempts>=4?'failed':'pending',available_at:new Date(Date.now()+Math.min(3600000,30000*2**row.attempts)).toISOString(),last_error:String(e.code??e.name??'Delivery error').slice(0,100)};}
 const {error:ue}=await db.from('discord_notification_queue').update({...result,locked_at:null}).eq('id',row.id).eq('status','processing');if(ue)console.error('Notification status update failed; inspect processing row',row.id,sent?'sent':'not confirmed');
 }
 }catch(e){console.error('Notification worker error:',e.code??e.name);}finally{setTimeout(run,15000).unref();}}
 setTimeout(run,3000).unref();
}

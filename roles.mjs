// Additive-only synchronization: shared marketplace roles are never removed.
const locks=new Map();
export async function syncRoles(db,guild,discordId){
 const key=guild.id+":"+discordId; const prior=locks.get(key)||Promise.resolve(); const task=prior.catch(()=>{}).then(()=>reconcile(db,guild,discordId)); locks.set(key,task); try{return await task;}finally{if(locks.get(key)===task)locks.delete(key);}
}
async function reconcile(db,guild,discordId){
 const check=async q=>{const {data,error}=await q;if(error)throw error;return data;};
 const config=await check(db.from('discord_integration').select('guild_id,client_role_id,platform_role_id,platform_role_policy').eq('id',true).single());
 if(config.guild_id!==guild.id)throw Error('Guild configuration changed');
 const account=await check(db.from('discord_accounts').select('user_id').eq('discord_id',discordId).maybeSingle());
 const allowed=account?await check(db.rpc('account_allowed',{p_user:account.user_id})):false;
 const products=new Set();
 if(allowed)for(let offset=0;;offset+=500){
 const rows=await check(db.from('purchases').select('id,product_id,order_id,orders(status,provider,provider_environment)').eq('user_id',account.user_id).eq('active',true).order('id').range(offset,offset+499));
 for(const p of rows)if(!p.order_id||(p.orders?.status==='paid'&&(p.orders.provider==='free'||p.orders.provider_environment==='live')))products.add(p.product_id);
 if(rows.length<500)break;
 }
 const desired=new Set(products.size?[config.client_role_id,config.platform_role_id].filter(Boolean):[]);
 const ids=[...products];
 for(let n=0;n<ids.length;n+=100){const mappings=await check(db.from('discord_product_roles').select('role_id').eq('guild_id',guild.id).in('product_id',ids.slice(n,n+100)));for(const m of mappings)desired.add(m.role_id);}
 const member=await guild.members.fetch({user:discordId,force:true});
 const me=await guild.members.fetchMe();await guild.roles.fetch();
 let added=0,failed=0,removed=0;
 // Reject elevated permissions, including channel/role management and moderation.
 const dangerous=['Administrator','ManageGuild','ManageRoles','ManageChannels','ManageWebhooks','ManageMessages','ManageThreads','KickMembers','BanMembers','ModerateMembers','MentionEveryone','ManageEvents','ManageNicknames','ManageGuildExpressions','ViewAuditLog','MoveMembers','MuteMembers','DeafenMembers'];
 const safe=role=>role&&!role.managed&&role.id!==guild.id&&role.comparePositionTo(me.roles.highest)<0&&!dangerous.some(p=>role.permissions.has(p))&&member.manageable;
 const mappings=[];
 for(let offset=0;;offset+=500){const rows=await check(db.from("discord_product_roles").select("product_id,role_id,role_policy").eq("guild_id",guild.id).order("product_id").range(offset,offset+499)); mappings.push(...rows);if(rows.length<500)break;}
 const shared=new Set([config.client_role_id,...mappings.filter(m=>m.role_policy!=="exclusive").map(m=>m.role_id)]);
 if(config.platform_role_policy!=="exclusive")shared.add(config.platform_role_id);
 const exclusive=new Set([...(config.platform_role_policy==="exclusive"?[config.platform_role_id]:[]),...mappings.filter(m=>m.role_policy==="exclusive").map(m=>m.role_id)].filter(id=>id&&!shared.has(id)));
 for(const id of desired){
 const role=guild.roles.cache.get(id);
 if(!role||role.managed||role.id===guild.id||role.comparePositionTo(me.roles.highest)>=0||dangerous.some(p=>role.permissions.has(p))||!member.manageable){failed++;continue;}
 if(member.roles.cache.has(id))continue;
 const current=await check(db.from('discord_accounts').select('user_id').eq('discord_id',discordId).maybeSingle());if(current?.user_id!==account.user_id)break;
 try{await member.roles.add(id,'Embernix active license synchronization');added++;if(exclusive.has(id))await check(db.from('discord_role_grants').upsert({guild_id:guild.id,discord_id:discordId,role_id:id}));}catch(e){failed++;console.error('Role assignment failed:',e.code??e.name);}
 }
 // Only remove currently configured exclusive roles previously recorded by this bot.
 const tracked=await check(db.from('discord_role_grants').select('role_id').eq('guild_id',guild.id).eq('discord_id',discordId));
 for(const id of desired)if(exclusive.has(id)&&member.roles.cache.has(id))await check(db.from('discord_role_grants').upsert({guild_id:guild.id,discord_id:discordId,role_id:id}));
 for(const {role_id:id} of tracked){
 if(!exclusive.has(id)||desired.has(id))continue;
 const current=await check(db.from('discord_accounts').select('user_id').eq('discord_id',discordId).maybeSingle());if(current?.user_id!==account?.user_id)break;
 // Recheck current eligibility on the next pass for linked accounts; no removal if the account changed.
 if(member.roles.cache.has(id)){if(!safe(guild.roles.cache.get(id))){failed++;continue;}try{await member.roles.remove(id,'Embernix exclusive role eligibility ended');removed++;}catch(e){failed++;continue;}}
 await check(db.from('discord_role_grants').delete().eq('guild_id',guild.id).eq('discord_id',discordId).eq('role_id',id));
 }
 return {linked:!!account,added,failed,removed,blocked:!!account&&!allowed};
}

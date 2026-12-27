import {ChannelType,PermissionFlagsBits as P,Events} from 'discord.js';
import {ensureControl,controlCurrent} from './ticket-conversation.mjs';
import {SITE} from './notification-ui.mjs';
import {isSnowflake,validCategory,mayCreate,ticketChannelName,ticketPanel,ticketModal,safeTicketError,customerDisplayName,categories} from './ticket-ui.mjs';
import {privateOverwrites} from './ticket-permissions.mjs';
const check=async q=>{const {data,error}=await q;if(error)throw Error(error.message);return data};
const ephemeral=64,allowedMentions={parse:[],repliedUser:false};
const memberPermissions=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles];
const readPermissions=[P.ViewChannel,P.ReadMessageHistory];
const unknown=(e,code)=>Number(e?.code)===code;
const baseSettings=()=>({enabled:isSnowflake(process.env.DISCORD_TICKET_PANEL_CHANNEL_ID)&&isSnowflake(process.env.DISCORD_TICKET_CATEGORY_ID),panel_channel_id:process.env.DISCORD_TICKET_PANEL_CHANNEL_ID,open_category_id:process.env.DISCORD_TICKET_CATEGORY_ID,closed_category_id:null,staff_role_ids:[],max_open:3,channel_prefix:'ticket',allow_guests:true,customer_close:true,customer_reopen:true,attachments:true,auto_archive:false,retention_hours:24,categories,legacy:true});
export function startTicketBridge(db,client,guildId){
 const owner=process.env.DISCORD_TICKET_OWNER_ID;
 if(!isSnowflake(owner)){console.warn('Ticket bridge disabled: configure DISCORD_TICKET_OWNER_ID');return;}
 const configured=async()=>{const c=await check(db.from('discord_integration').select('guild_id').eq('id',true).single());return c.guild_id===guildId;};
 const settings=async()=>{const cfg=await check(db.from('discord_ticket_settings').select('*').eq('guild_id',guildId).maybeSingle());return cfg?{...baseSettings(),...cfg,legacy:false}:baseSettings()};
 const identity=async id=>(await check(db.rpc('discord_ticket_identity',{p_guild:guildId,p_discord:id})))?.[0]??null;
 const participant=async id=>await check(db.rpc('discord_ticket_participant',{p_ticket:id,p_guild:guildId}));
 const mappingFor=async id=>await check(db.from('discord_ticket_channels').select('*').eq('ticket_id',id).maybeSingle());
 const ticketFor=async id=>await check(db.from('support_tickets').select('*').eq('id',id).single());
 const mappingByChannel=async id=>await check(db.from('discord_ticket_channels').select('*').eq('channel_id',id).eq('guild_id',guildId).is('archived_at',null).maybeSingle());
 const rolesFor=async(guild,cfg)=>{const roles=await guild.roles.fetch();return cfg.staff_role_ids.filter(id=>id!==guildId&&roles.has(id)&&!roles.get(id).managed)};
 const fetchChannel=async(guild,id)=>await guild.channels.fetch(id,{force:true}).catch(e=>{if(unknown(e,10003))return null;throw e});
 const fetchMember=async(guild,id)=>await guild.members.fetch({user:id,force:true}).catch(e=>{if(unknown(e,10007))return null;throw e});
 async function secure(channel,guild,pid,roles){
  if(!privateOverwrites(channel,guildId,client.user.id,owner,pid,P.ViewChannel,roles))return false;
  await guild.roles.fetch();await guild.members.fetchMe();
  return !channel.permissionsFor(guild.roles.everyone).has(P.ViewChannel)&&channel.permissionsFor(client.user).has(P.ViewChannel);
 }
 const roleUnion=(mapping,roles)=>[...new Set([...(mapping?.staff_role_ids??[]),...roles])];
 async function syncPermissions(channel,guild,ticket,mapping,cfg){
  const pid=mapping.participant_id,roles=await rolesFor(guild,cfg);
  if(channel.topic!=='embernix-ticket:'+ticket.id||!await secure(channel,guild,pid,roleUnion(mapping,roles)))throw Error('Unsafe ticket channel');
  // Remove old grants before applying new ones. Record the allowed set before writes so a restart can recover safely.
  for(const id of mapping.staff_role_ids??[])if(!roles.includes(id)&&channel.permissionOverwrites.cache.has(id))await channel.permissionOverwrites.delete(id);
  if(JSON.stringify(mapping.staff_role_ids)!==JSON.stringify(roles)){
   await check(db.from('discord_ticket_channels').update({staff_role_ids:roles}).eq('ticket_id',ticket.id));mapping.staff_role_ids=roles;
  }
  const canSend=ticket.status!=='closed';
  async function setAccess(id,member,allowed){
   const ow=channel.permissionOverwrites.cache.get(id);
   if(!allowed){if(ow?.allow.has(P.ViewChannel))await channel.permissionOverwrites.edit(id,{ViewChannel:false,SendMessages:false,ReadMessageHistory:false,AttachFiles:false});return}
   const files=canSend&&cfg.attachments;
   if(!ow?.allow.has(P.ViewChannel)||!ow.allow.has(P.ReadMessageHistory)||ow.allow.has(P.SendMessages)!==canSend||ow.allow.has(P.AttachFiles)!==files||(!canSend&&!ow.deny.has(P.SendMessages))||(!files&&!ow.deny.has(P.AttachFiles))){
    await channel.permissionOverwrites.edit(member,{ViewChannel:true,ReadMessageHistory:true,SendMessages:canSend,AttachFiles:files});
   }
  }
  for(const id of roles)await setAccess(id,guild.roles.cache.get(id),true);
  if(pid&&pid!==owner&&pid!==client.user.id){
   const eligible=await participant(ticket.id)===pid;
   const member=eligible?await fetchMember(guild,pid):null;
   await setAccess(pid,member,!!member);
  }
  if(!await secure(channel,guild,pid,roles))throw Error('Unsafe ticket channel');
  const target=ticket.status==='closed'?cfg.closed_category_id||cfg.open_category_id:cfg.open_category_id;
  if(target&&channel.parentId!==target){
   const cat=await fetchChannel(guild,target);if(cat?.type!==ChannelType.GuildCategory)throw Error('Ticket category unavailable');
   await channel.setParent(target,{lockPermissions:false});
   if(!await secure(channel,guild,pid,roles))throw Error('Unsafe ticket channel');
  }
 }
 async function channelFor(ticket,guild,cfg){
  if(ticket.source!=='discord')return null;
  let mapping=await mappingFor(ticket.id),channel;
  if(mapping&&mapping.guild_id!==guildId)throw Error('Guild mismatch');
  if(mapping?.archived_at&&ticket.status==='closed')return null;
  if(mapping&&!mapping.archived_at){
   channel=await fetchChannel(guild,mapping.channel_id);
   if(channel){await syncPermissions(channel,guild,ticket,mapping,cfg);return {channel,mapping}}
   // Do not silently replace a manually deleted channel unless the ticket was explicitly reopened.
   if(ticket.status==='closed')throw Error('Ticket channel is missing');
  }
  await fetchMember(guild,owner);
  const topic='embernix-ticket:'+ticket.id;
  const matches=[...(await guild.channels.fetch()).values()].filter(c=>c?.type===ChannelType.GuildText&&c.topic===topic);
  if(matches.length>1)throw Error('Duplicate ticket channels');
  // Preserve any previously bound participant, even when the account is unlinked.
  const pid=mapping?mapping.participant_id:await participant(ticket.id);
  const eligible=pid&&await participant(ticket.id)===pid&&await fetchMember(guild,pid);
  if(!mapping&&ticket.source==='discord'&&!eligible)throw Error('Discord ticket participant unavailable');
  const roles=await rolesFor(guild,cfg),canSend=ticket.status!=='closed';
  const access={allow:canSend?(cfg.attachments?memberPermissions:memberPermissions.filter(p=>p!==P.AttachFiles)):readPermissions,deny:canSend?(cfg.attachments?[]:[P.AttachFiles]):[P.SendMessages,P.AttachFiles]};
  const overwrites=[{id:guild.id,type:0,deny:[P.ViewChannel]},{id:owner,type:1,allow:memberPermissions},{id:client.user.id,type:1,allow:memberPermissions},...roles.map(id=>({id,type:0,...access}))];
  if(eligible&&pid!==owner&&pid!==client.user.id)overwrites.push({id:pid,type:1,...access});
  if(matches.length)channel=matches[0];
  else{
   const parent=ticket.status==='closed'?cfg.closed_category_id||cfg.open_category_id:cfg.open_category_id;
   if(parent&&(await fetchChannel(guild,parent))?.type!==ChannelType.GuildCategory)throw Error('Ticket category unavailable');
   channel=await guild.channels.create({name:ticketChannelName(ticket,cfg.channel_prefix),type:ChannelType.GuildText,topic,permissionOverwrites:overwrites,...(parent?{parent}:{})});
  }
  if(!await secure(channel,guild,pid,roleUnion(mapping,roles)))throw Error('Unsafe ticket channel');
  const patch={guild_id:guildId,channel_id:channel.id,participant_id:pid,staff_role_ids:roles,archived_at:null,mirror_detached_at:null,control_message_id:null,control_revision:null};
  mapping=await check(mapping?db.from('discord_ticket_channels').update(patch).eq('ticket_id',ticket.id).select('*').single():db.from('discord_ticket_channels').insert({ticket_id:ticket.id,...patch}).select('*').single());
  await syncPermissions(channel,guild,ticket,mapping,cfg);
  return {channel,mapping};
 }
 const panelRecord=()=>check(db.from('discord_ticket_panel').select('*').eq('guild_id',guildId).maybeSingle());
 async function removePanelMessage(guild,prior){
  if(!prior)return;
  const channel=await fetchChannel(guild,prior.channel_id);if(!channel)return;
  const msg=await channel.messages.fetch(prior.message_id).catch(e=>{if(unknown(e,10008))return null;throw e});
  if(msg){if(msg.author.id!==client.user.id)throw Error('Panel is not bot-owned');await msg.delete()}
 }
 let panelBusy=false;
 async function publishPanel(guild,cfg,remove=false){
  if(panelBusy)throw Error('Panel update already running');
  panelBusy=true;try{
   const prior=await panelRecord();
   if(remove){await removePanelMessage(guild,prior);await check(db.from('discord_ticket_panel').delete().eq('guild_id',guildId));return}
   if(!cfg.enabled||!cfg.panel_channel_id||!cfg.open_category_id)throw Error('Panel is not configured');
   const channel=await fetchChannel(guild,cfg.panel_channel_id),category=await fetchChannel(guild,cfg.open_category_id);
   if(channel?.type!==ChannelType.GuildText||category?.type!==ChannelType.GuildCategory)throw Error('Panel channel or ticket category unavailable');
   let msg=prior?.channel_id===channel.id?await channel.messages.fetch(prior.message_id).catch(e=>{if(unknown(e,10008))return null;throw e}):null;
   if(msg&&msg.author.id!==client.user.id)throw Error('Panel is not bot-owned');
   // A request marker lets retries recover a panel whose send succeeded before DB persistence.
   const payload=ticketPanel(cfg),marker=cfg.panel_request_id?'en:ticket-panel:category:'+cfg.panel_request_id:'en:ticket-panel:category';
   payload.components.find(c=>c.type===17).components.find(c=>c.type===1&&c.components[0].type===3).components[0].custom_id=marker;
   if(!msg&&cfg.panel_request_id){
    const recent=await channel.messages.fetch({limit:50});
    msg=recent.find(m=>m.author.id===client.user.id&&JSON.stringify(m.components).includes(marker))??null;
   }
   if(msg)msg=await msg.edit(payload);else msg=await channel.send({...payload,...(cfg.panel_request_id?{nonce:'p-'+cfg.panel_request_id.replace(/-/g,'').slice(0,22),enforceNonce:true}:{})});
   await check(db.from('discord_ticket_panel').upsert({guild_id:guildId,channel_id:channel.id,message_id:msg.id}));
   if(prior&&prior.message_id!==msg.id)await removePanelMessage(guild,prior).catch(e=>console.warn('Old panel cleanup failed:',e.message));
  }finally{panelBusy=false}
 }
 const mark=async(row,patch)=>check(db.from('discord_ticket_outbox').update(patch).eq('id',row.id).eq('state','sending'));
 async function refreshControl(channel,mapping,ticket,options={}){
  return await ensureControl(channel,mapping,ticket,client.user.id,async patch=>{
   await check(db.from('discord_ticket_channels').update(patch).eq('ticket_id',ticket.id).eq('channel_id',channel.id).select('ticket_id').single());
  },e=>console.warn('Ticket control pin unavailable',ticket.id,e.code??'permission'),options);
 }
 async function refreshNativeControl(channel,mapping,ticket){
  const first=await check(db.from('support_ticket_messages').select('body').eq('ticket_id',ticket.id).order('message_number').limit(1).maybeSingle());
  const assignee=ticket.assigned_to?await check(db.from('discord_accounts').select('discord_id').eq('user_id',ticket.assigned_to).maybeSingle()):null;
  return await refreshControl(channel,mapping,ticket,{description:first?.body??'',assigneeDiscordId:assignee?.discord_id??null});
 }
 async function detachWebsiteMirror(channel,guild,ticket,mapping,cfg){
  // Original website conversation continues unchanged. The old Discord
  // channel remains private and readable, and is never auto-deleted.
  await syncPermissions(channel,guild,{...ticket,status:'closed'},mapping,cfg);
  if(mapping.mirror_detached_at&&controlCurrent(mapping.control_revision))return;
  await refreshControl(channel,mapping,ticket,{detached:true});
  if(!mapping.mirror_detached_at)await check(db.from('discord_ticket_channels').update({mirror_detached_at:new Date().toISOString()}).eq('ticket_id',ticket.id).eq('channel_id',channel.id));
 }
 let busy=false,reconcileOffset=0,lastPanelAttempt=0;
 async function tick(){
  if(busy)return;busy=true;
  try{
   if(!await configured())return;
   if(!(await identity(owner))?.is_staff){console.warn('Ticket worker paused: owner must be a verified linked administrator');return}
   const cfg=await settings(),guild=await client.guilds.fetch(guildId);
   if(cfg.panel_request_id&&cfg.panel_request_id!==cfg.panel_processed_id&&Date.now()-lastPanelAttempt>30000){
    lastPanelAttempt=Date.now();
    try{await publishPanel(guild,cfg,cfg.panel_action==='remove');await check(db.from('discord_ticket_settings').update({panel_processed_id:cfg.panel_request_id}).eq('guild_id',guildId).eq('panel_request_id',cfg.panel_request_id))}catch(e){console.error('Panel update failed:',e.message)}
   }
   const stale=await check(db.from('discord_ticket_outbox').select('*').eq('state','sending').lt('started_at',new Date(Date.now()-10*60_000).toISOString()).limit(20));
   // All work now edits/reuses one control card. Stale attempts can safely
   // retry without resending conversation text.
   for(const row of stale)await mark(row,{state:row.attempts<5?'pending':'failed',next_attempt_at:new Date().toISOString()});
   const rows=await check(db.from('discord_ticket_outbox').select('*').eq('state','pending').lte('next_attempt_at',new Date().toISOString()).order('id').limit(20));
   for(const row of rows){
    const attempts=(row.attempts??0)+1;
    const claimed=await check(db.from('discord_ticket_outbox').update({state:'sending',attempts,started_at:new Date().toISOString()}).eq('id',row.id).eq('state','pending').select('id'));
    if(!claimed.length)continue;
    try{
     const ticket=await ticketFor(row.ticket_id);
     if(ticket.source!=='discord'){await mark(row,{state:'skipped'});continue}
     const result=await channelFor(ticket,guild,cfg);
     if(!result){await mark(row,{state:'skipped'});continue}
     const {channel,mapping}=result;
     const name=ticketChannelName(ticket,cfg.channel_prefix);
     if(channel.name!==name)await channel.setName(name);
     const card=await refreshNativeControl(channel,mapping,ticket);
     await mark(row,{state:'sent',delivered_message_id:card.id});
    }catch(e){
     console.error('Ticket control delivery failed',row.id,e.message);
     await mark(row,{state:attempts<5?'pending':'failed',next_attempt_at:new Date(Date.now()+Math.min(600000,15000*2**(attempts-1))).toISOString()});
    }
   }
   const mappings=await check(db.from('discord_ticket_channels').select('*').eq('guild_id',guildId).is('archived_at',null).order('ticket_id').range(reconcileOffset,reconcileOffset+9));
   reconcileOffset=mappings.length===10?reconcileOffset+10:0;
   for(const mapping of mappings)try{
    const ticket=await ticketFor(mapping.ticket_id),channel=await fetchChannel(guild,mapping.channel_id);
    if(!channel)continue;
    if(ticket.source==='website'){await detachWebsiteMirror(channel,guild,ticket,mapping,cfg);continue}
    await syncPermissions(channel,guild,ticket,mapping,cfg);
    // Upgrade existing ticket cards once, without replaying any chat messages.
    if(!controlCurrent(mapping.control_revision))await refreshNativeControl(channel,mapping,ticket);
    if(cfg.auto_archive&&ticket.status==='closed'&&ticket.closed_at&&Date.now()-Date.parse(ticket.closed_at)>=cfg.retention_hours*3600000){
     const outstanding=await check(db.from('discord_ticket_outbox').select('id').eq('ticket_id',ticket.id).neq('state','sent').neq('state','skipped').limit(1));
     if(!outstanding.length&&(await ticketFor(ticket.id)).status==='closed'){
      await channel.delete();await check(db.from('discord_ticket_channels').update({archived_at:new Date().toISOString()}).eq('ticket_id',ticket.id).eq('channel_id',channel.id));
     }
    }
   }catch(e){console.error('Ticket permission or retention update failed',mapping.ticket_id,e.message)}
  }catch(e){console.error('Ticket worker error',e.message)}finally{busy=false}
 }
 const waitForChannel=async id=>{for(let j=0;j<8;j++){const m=await mappingFor(id);if(m&&!m.archived_at)return m;await new Promise(resolve=>setTimeout(resolve,1000))}return null};
 async function authorized(mapping,actor,guild,cfg){
  if(!mapping)return null;
  const i=await identity(actor);if(!i?.eligible)return null;
  if(mapping.participant_id===actor&&await participant(mapping.ticket_id)===actor)return {staff:false,roles:[]};
  if(!i.user_id)return null;
  const member=await fetchMember(guild,actor);if(!member)return null;
  const roles=(await rolesFor(guild,cfg)).filter(id=>member.roles.cache.has(id));
  if(actor===owner&&i.is_staff||roles.length)return {staff:true,roles};
  return null;
 }
 const respondArgs=(mapping,user,id,body,status,actor)=>({p_guild:guildId,p_channel:mapping.channel_id,p_discord:user,p_message:id,p_body:body,p_status:status,p_staff:actor.staff,p_roles:actor.roles});
 const respond=async(mapping,user,id,body,status,actor)=>check(db.rpc('discord_ticket_respond_v2',respondArgs(mapping,user,id,body,status,actor)));
 client.on(Events.MessageCreate,async m=>{
  if(m.author.bot||m.system||m.guildId!==guildId||m.channel?.type!==ChannelType.GuildText||!m.channel.topic?.startsWith('embernix-ticket:'))return;
  const status=m.content.trim()==='!close'?'closed':m.content.trim()==='!reopen'?'open':null;
  if(!status||m.attachments.size)return; // Native conversation stays in Discord.
  try{
   if(!await configured())return;
   const cfg=await settings(),mapping=await mappingByChannel(m.channelId);if(!mapping)return;
   if((await ticketFor(mapping.ticket_id)).source!=='discord')return;
   const actor=await authorized(mapping,m.author.id,m.guild,cfg);if(!actor)return;
   const channel=await fetchChannel(m.guild,m.channelId);if(!channel||!await secure(channel,m.guild,mapping.participant_id,roleUnion(mapping,await rolesFor(m.guild,cfg))))return;
   await respond(mapping,m.author.id,m.id,'',status,actor);
   await syncPermissions(channel,m.guild,await ticketFor(mapping.ticket_id),mapping,cfg);
   void tick();
  }catch(e){console.error('Ticket action rejected',e.message);await m.reply({content:safeTicketError(e),allowedMentions}).catch(()=>{})}
 });
 client.on(Events.InteractionCreate,async i=>{
  const panelCommand=i.isChatInputCommand()&&i.commandName==='ticket-panel';
  const panelAction=(i.isStringSelectMenu()||i.isModalSubmit())&&i.customId.startsWith('en:ticket-panel:');
  const ticketAction=i.isButton()&&i.customId.startsWith('en:ticket:');
  if(!panelCommand&&!panelAction&&!ticketAction)return;
  const say=async content=>i.deferred||i.replied?i.editReply(content):i.reply({content,flags:ephemeral,allowedMentions});
  try{
   if(i.guildId!==guildId||!await configured())return await say('This action is not available in this server.');
   const cfg=await settings();
   if(panelCommand||panelAction){
    if(!cfg.enabled)return await say('Discord ticket creation is disabled.');
    if(i.channelId!==cfg.panel_channel_id)return await say('Use the configured support panel channel.');
   }
   if(panelCommand){
    if(i.user.id!==owner||!(await identity(i.user.id))?.is_staff)return await say('Only the configured linked administrator may publish the support panel.');
    await i.deferReply({flags:ephemeral});await publishPanel(i.guild,cfg);return await say('Support panel published.');
   }
   if(panelAction){
    if(i.isStringSelectMenu()&&i.customId.startsWith('en:ticket-panel:category')){
     const published=await panelRecord();
     if(published?.channel_id!==i.channelId||published.message_id!==i.message?.id)return await say('This support panel is no longer active.');
     const category=i.values[0],actor=await identity(i.user.id);
     if(!mayCreate(actor,category,cfg))return await say(actor?.eligible&&cfg.allow_guests===false&&!actor.user_id?'Connect your Discord account at '+SITE+'/account/settings before opening a ticket.':'This support category is unavailable or your account is restricted.');
     return await i.showModal(ticketModal(category));
    }
    const match=/^en:ticket-panel:create:(general|technical|billing|downloads)$/.exec(i.customId);
    if(!i.isModalSubmit()||!match||!validCategory(match[1]))return await say('Invalid ticket form.');
    await i.deferReply({flags:ephemeral});
    if(!mayCreate(await identity(i.user.id),match[1],cfg))return await say('Ticket creation is unavailable for this account or category.');
    const id=await check(db.rpc('create_discord_support_ticket',{p_guild:guildId,p_discord:i.user.id,p_name:customerDisplayName(i.user),p_request:i.id,p_subject:i.fields.getTextInputValue('subject'),p_category:match[1],p_body:i.fields.getTextInputValue('body')}));
    void tick();const mapping=await waitForChannel(id);
    if(mapping?.participant_id===i.user.id&&await participant(id)===i.user.id)return await say('Your ticket has been created: <#'+mapping.channel_id+'>');
    return await say('Your ticket was saved. Channel preparation is pending. Please do not submit another ticket.');
   }
   const match=/^en:ticket:(open|closed|claim|unclaim):([0-9a-f-]{36})(?::(?:\d+|control))?$/i.exec(i.customId);
   if(!match)return await say('Invalid ticket action.');
   await i.deferReply({flags:ephemeral});
   const mapping=await mappingByChannel(i.channelId),actor=await authorized(mapping,i.user.id,i.guild,cfg);
   const channel=await fetchChannel(i.guild,i.channelId);
   if(!actor||mapping.ticket_id!==match[2]||!channel||channel.topic!=='embernix-ticket:'+mapping.ticket_id||!await secure(channel,i.guild,mapping.participant_id,roleUnion(mapping,await rolesFor(i.guild,cfg))))return await say('This action is not available to you.');
   if((await ticketFor(mapping.ticket_id)).source!=='discord')return await say('This ticket continues on the website.');
   if(mapping.control_message_id&&i.message?.id!==mapping.control_message_id)return await say('Use the pinned ticket controls.');
   if(['claim','unclaim'].includes(match[1])){
    if(!actor.staff)return await say('Only support staff can claim tickets.');
    await check(db.rpc('discord_claim_support_ticket',{p_guild:guildId,p_channel:mapping.channel_id,p_discord:i.user.id,p_roles:actor.roles,p_request:i.id,p_claim:match[1]==='claim'}));
    void tick();return await say(match[1]==='claim'?'Ticket claimed.':'Ticket unclaimed.');
   }
   await respond(mapping,i.user.id,i.id,'',match[1],actor);
   await syncPermissions(channel,i.guild,await ticketFor(mapping.ticket_id),mapping,cfg);
   void tick();await say(match[1]==='closed'?'Ticket closed.':'Ticket reopened.');
  }catch(e){console.error('Ticket interaction rejected',e.message);await say(safeTicketError(e)).catch(()=>{})}
 });
 setInterval(tick,5000);void tick();
}

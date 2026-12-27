import {startTicketBridge} from './ticket-bridge.mjs';
import {startMaintenanceWorker} from './maintenance.mjs';
import {startDMWorker} from './dm-worker.mjs';
import {startNotificationWorker} from './notifications.mjs';
import {startRoleWorker} from './worker.mjs';
import {syncRoles} from './roles.mjs';
import {Client, GatewayIntentBits, Events, MessageFlags, SlashCommandBuilder} from 'discord.js';
import {createClient} from '@supabase/supabase-js';
const {DISCORD_BOT_TOKEN,SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY}=process.env;
if(!DISCORD_BOT_TOKEN||!SUPABASE_URL||!SUPABASE_SERVICE_ROLE_KEY) throw new Error('Missing bot environment configuration.');
const db=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const site='https://www.embernix.org';
const commands=[['link','Connect your Embernix account'],['unlink','Disconnect your Embernix account'],['sync','Synchronize your Embernix customer roles'],['help','Show Embernix commands'],['ticket-panel','Publish or refresh the support ticket panel']].map(([name,description])=>new SlashCommandBuilder().setName(name).setDescription(description).toJSON());
async function configuredGuild(){const {data,error}=await db.from('discord_integration').select('guild_id').eq('id',true).maybeSingle();if(error)throw error;return data?.guild_id;}
const guildId=await configuredGuild();
if(!guildId)throw new Error('Configure the Discord server in Embernix administration first.');
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent]});
client.once(Events.ClientReady,async c=>{try{const guild=await c.guilds.fetch(guildId);for(const command of commands){const existing=(await guild.commands.fetch()).find(x=>x.name===command.name);if(existing)await guild.commands.edit(existing.id,command);else await guild.commands.create(command);}startRoleWorker(db,c,guildId);startNotificationWorker(db,c,guildId);startDMWorker(db,c);startTicketBridge(db,c,guildId);startMaintenanceWorker(db);console.log(`Ready as ${c.user.tag}; Supabase connected; ${commands.length} commands registered in ${guild.name}.`);}catch(e){console.error('Command registration failed:',e.message);}});
client.on(Events.InteractionCreate,async i=>{
 if(!i.isChatInputCommand()||i.commandName==='ticket-panel'||!commands.some(c=>c.name===i.commandName))return;
 try{
 await i.deferReply({flags:MessageFlags.Ephemeral});
 if(i.guildId!==await configuredGuild())return await i.editReply('This command is not available in this server.');
 if(i.commandName==='help')return await i.editReply('**Embernix commands**\n`/link` Connect your account\n`/unlink` Disconnect your account\n`/sync` Synchronize your roles\n`/help` Show commands');
 const {data,error}=await db.from('discord_accounts').select('discord_id').eq('discord_id',i.user.id).maybeSingle();if(error)throw error;
 const settings=`${site}/account/settings`;
 if(i.commandName==='link')return await i.editReply(data?'Your Discord account is already connected.':`Sign in to Embernix and connect Discord from [Account settings](${settings}).`);
 if(i.commandName==='unlink')return await i.editReply(data?`Disconnect Discord from [Account settings](${settings}).`:'Your Discord account is not connected.');
 if(!data)return await i.editReply(`Connect your account first in [Account settings](${settings}).`);
 const result=await syncRoles(db,i.guild,i.user.id);
 return await i.editReply(result.blocked?'Your account is not eligible for synchronization.':`Role synchronization complete. ${result.added} role(s) added. ${result.failed} role(s) could not be assigned. ${result.removed} exclusive role(s) removed. Shared roles are preserved.`);
 }catch(e){console.error('Command failed:',e.code??e.name);if(i.deferred||i.replied)await i.editReply('Unable to complete this request. Please try again later.').catch(()=>{});else await i.reply({content:'Unable to complete this request.',flags:MessageFlags.Ephemeral}).catch(()=>{});}
});
client.on(Events.Error,()=>console.error('Discord client error.'));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{client.destroy();process.exit(0);});
await client.login(DISCORD_BOT_TOKEN);

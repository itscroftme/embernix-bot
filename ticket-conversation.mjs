// Traditional rich embeds for dedicated ticket channels only.
// Keep buttons in a separate native action row; global notifications are unchanged.
import {createHash} from 'node:crypto';
import {SITE,link,safeText,plain} from './notification-ui.mjs';
import {ticketText} from './notification-data.mjs';
import {categories,isSnowflake} from './ticket-ui.mjs';

const mentions={parse:[],repliedUser:false};
const pinAttempts=new Map();
const accent=0xA78BFA;
const revisionPrefix='d706a001';
const closed=t=>t.status==='closed';
const action=(t,name,label,style=2)=>({type:2,style,label,custom_id:'en:ticket:'+name+':'+t.id+':control'});
const userLabel=(id,name,fallback)=>isSnowflake(id)?'<@'+id+'>':safeText(name,80)||fallback;
const number=t=>String(t.ticket_number).padStart(4,'0');
const field=(name,value,inline=false)=>({name,value,inline});

// Discord caps each embed field value at 1024 characters. Split long original
// descriptions on nearby whitespace where possible and preserve all modal text.
function descriptionFields(subject,description){
 const fields=[];
 let remaining=plain(ticketText(description),2000)||'No message provided.';
 while(remaining.length>1024){
  let end=1024;
  const whitespace=Math.max(remaining.lastIndexOf('\n',end-1),remaining.lastIndexOf(' ',end-1));
  if(whitespace>=end-100)end=whitespace+1;
  if(/[\uD800-\uDBFF]/.test(remaining[end-1]))end--;
  fields.push(field(fields.length?'\u200b':subject,remaining.slice(0,end)));
  remaining=remaining.slice(end);
 }
 if(remaining)fields.push(field(fields.length?'\u200b':subject,remaining));
 return fields;
}
export function controlPayload(t,{shared=false,description='',detached=false,assigneeDiscordId=null}={}){
 const title='Support ticket #'+number(t);
 const subject=safeText(t.subject,120)||'Ticket details';
 if(detached){
  const website=shared&&t.user_id?SITE+'/account/tickets/'+t.id:SITE+'/admin/tickets/'+t.id;
  return {embeds:[{title,color:accent,description:'**'+subject+'**\nThis ticket continues on the website. Previous Discord messages are retained here.'}],
   components:[{type:1,components:[link('Continue on website',website),{...action(t,'detached','Read only'),disabled:true}]}],allowedMentions:mentions};
 }
 const category=categories.find(c=>c.value===t.category)?.label??'Support';
 const customer=userLabel(t.discord_creator_id,t.discord_creator_name,'Customer');
 const assignee=t.assigned_to?userLabel(assigneeDiscordId,t.assigned_name,'Support staff'):'Unassigned';
 // Two inline fields, each with a second labeled value, then a full-width
 // issue field. Discord may stack inline fields on narrower clients.
 const fields=[
  field('Customer',customer+'\n\n**Status**\n'+(closed(t)?'🔴 Closed':'🟢 Open'),true),
  field('Category',safeText(category,80)+'\n\n**Assigned to**\n'+assignee,true),
  ...descriptionFields(subject,description)
 ];
 const buttons=closed(t)?[action(t,'open','Reopen ticket',3)]:[
  t.assigned_to?action(t,'unclaim','Unclaim',2):action(t,'claim','Claim ticket',1),
  action(t,'closed','Close ticket',4)
 ];
 return {embeds:[{title,color:accent,fields}],components:[{type:1,components:buttons}],allowedMentions:mentions};
}
// Maintain the existing 64-hex-character DB constraint. A renderer prefix
// makes old cards recognizable for the one-time background upgrade.
export const controlRevision=payload=>revisionPrefix+createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(revisionPrefix.length);
export const controlCurrent=revision=>typeof revision==='string'&&revision.startsWith(revisionPrefix);

function hasCustomId(nodes,ids){
 return (nodes??[]).some(node=>{
  const id=node.customId??node.custom_id??node.data?.custom_id;
  return ids.includes(id)||hasCustomId(node.components??node.data?.components,ids);
 });
}
export function controlMatches(m,botId,id){
 return m?.author?.id===botId&&hasCustomId(m.components,['en:ticket:open:'+id+':control','en:ticket:closed:'+id+':control','en:ticket:detached:'+id+':control']);
}
function isV2(m){
 return (Number(m.flags?.bitfield??m.flags??0)&32768)!==0||
  (m.components??[]).some(c=>(c.type??c.data?.type)===17);
}
const unknownMessage=e=>Number(e?.code)===10008;

// Discord does not permit removing IS_COMPONENTS_V2 from a sent message.
// Only replace verified bot-owned ticket controls, never the conversation.
// Send the traditional card first, recover it on retries, then remove the
// old V2 card before saving the new ID. No user messages are touched.
export async function ensureControl(channel,mapping,ticket,botId,saveControl,onPinError=()=>{},options={}){
 const payload=controlPayload(ticket,{shared:!!mapping.participant_id,...options}),revision=controlRevision(payload);
 let msg=null;
 if(mapping.control_message_id){
  try{msg=await channel.messages.fetch({message:mapping.control_message_id,force:true})}
  catch(e){if(!unknownMessage(e))throw e}
  if(msg&&!controlMatches(msg,botId,ticket.id))throw Error('Unexpected ticket control message');
 }
 if(!msg||isV2(msg)){
  const recent=await channel.messages.fetch({limit:100});
  const candidates=new Map([...recent.values()].filter(m=>controlMatches(m,botId,ticket.id)).map(m=>[m.id,m]));
  if(msg)candidates.set(msg.id,msg);
  const old=[...candidates.values()].filter(isV2);
  const current=[...candidates.values()].filter(m=>!isV2(m));
  if(old.length>1||current.length>1)throw Error('Multiple ticket control messages');
  msg=current[0]??null;
  if(msg)msg=await msg.edit(payload);
  else msg=await channel.send({...payload,nonce:'a6-'+channel.id,enforceNonce:true});
  if(old[0]){
   try{await old[0].delete()}catch(e){if(!unknownMessage(e))throw e}
  }
 }else if(mapping.control_revision!==revision){msg=await msg.edit(payload)}
 if(mapping.control_message_id!==msg.id||mapping.control_revision!==revision){
  await saveControl({control_message_id:msg.id,control_revision:revision});
  Object.assign(mapping,{control_message_id:msg.id,control_revision:revision});
 }
 if(!msg.pinned&&Date.now()-(pinAttempts.get(channel.id)??0)>=300000){
  pinAttempts.set(channel.id,Date.now());
  try{await msg.pin('Embernix ticket controls');pinAttempts.delete(channel.id)}catch(e){onPinError(e)}
 }else if(msg.pinned)pinAttempts.delete(channel.id);
 if(pinAttempts.size>1000)pinAttempts.delete(pinAttempts.keys().next().value);
 return msg;
}

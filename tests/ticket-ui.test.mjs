import test from 'node:test';
import assert from 'node:assert/strict';
import {categories,ticketPanel,ticketModal,mayCreate,ticketChannelName,customerDisplayName,safeTicketError} from '../ticket-ui.mjs';
const flatten=nodes=>nodes.flatMap(n=>[n,...flatten(n.components??[])]);
test('text-only panel contains four categories, two site links, no image/thumbnail or mentions',()=>{
 const payload=ticketPanel(),components=flatten(payload.components);
 assert.equal(payload.flags,32768);
 assert.equal(payload.content,undefined);
 assert.equal(payload.embeds,undefined);
 assert.deepEqual(payload.allowedMentions,{parse:[]});
 assert.ok(!components.some(c=>[9,11,12].includes(c.type)));
 assert.deepEqual(components.find(c=>c.type===3).options.map(o=>o.value),categories.map(c=>c.value));
 assert.equal(components.filter(c=>c.type===2&&c.style===5).length,2);
});
test('selective linking rules and safe inputs',()=>{
 const guest={eligible:true,user_id:null},linked={eligible:true,user_id:'example'};
 for(const c of categories){
  assert.equal(mayCreate(guest,c.value),true);
  assert.equal(mayCreate(linked,c.value),true);
  assert.equal(mayCreate({...linked,eligible:false},c.value),false);
  const modal=ticketModal(c.value);
  assert.equal(modal.custom_id,'en:ticket-panel:create:'+c.value);
  assert.deepEqual(modal.components.map(c=>c.components[0].custom_id),['subject','body']);
 }
 assert.equal(mayCreate(null,'general'),false);
 assert.throws(()=>ticketModal('invalid'));
 assert.equal(customerDisplayName({username:'\n Guest\u0000'}),'Guest');
 assert.equal(ticketChannelName({status:'open',ticket_number:42}),'ticket-0042');
 assert.equal(ticketChannelName({status:'closed',ticket_number:42}),'closed-0042');
 assert.doesNotMatch(safeTicketError(Error('private secret')),/private secret/);
});
import {privateOverwrites} from '../ticket-permissions.mjs';
test('private channel rejects public or extra role/member access',()=>{
 const view=1n;
 const ow=(id,type,allow=[],deny=[])=>({id,type,allow:new Set(allow),deny:new Set(deny)});
 const base=[ow('guild',0,[],[view]),ow('owner',1,[view]),ow('bot',1,[view]),ow('customer',1,[view])];
 const channel=entries=>({type:0,guildId:'guild',permissionOverwrites:{cache:new Map(entries.map(e=>[e.id,e]))}});
 const safe=c=>privateOverwrites(c,'guild','bot','owner','customer',view);
 assert.equal(safe(channel(base)),true);
 assert.equal(safe(channel(base.slice(1))),false);
 assert.equal(safe(channel([...base,ow('stranger',1,[view])])),false);
 assert.equal(safe(channel([...base,ow('supportRole',0,[view])])),false);
 assert.equal(safe(channel([...base.filter(e=>e.id!=='customer'),ow('customer',0,[view])])),false);
 assert.equal(safe({...channel(base),guildId:'another'}),false);
 assert.equal(safe({...channel(base),type:5}),false);
 assert.equal(privateOverwrites(channel(base),'guild','bot','owner',null,view),false);
});
test('configured panel honors custom labels, visibility, accent and guest choice',()=>{
 const guest={eligible:true,user_id:null};
 const cfg={enabled:true,allow_guests:false,panel_title:'Custom help',panel_description:'Open a case',accent:'#123456',categories:categories.map(c=>({...c,enabled:c.value!=='billing',label:c.value==='technical'?'Technical help':c.label,emoji:c.value==='technical'?'🛠️':''}))};
 const payload=ticketPanel(cfg),container=payload.components[0],options=flatten(payload.components).find(c=>c.type===3).options;
 assert.equal(container.accent_color,0x123456);
 assert.equal(options.length,3);
 assert.equal(options.find(c=>c.value==='technical').label,'Technical help');
 assert.deepEqual(options.find(c=>c.value==='technical').emoji,{name:'🛠️'});
 assert.equal(mayCreate(guest,'technical',cfg),false);
 assert.equal(mayCreate({eligible:true,user_id:'linked'},'billing',cfg),false);
 assert.equal(mayCreate(guest,'downloads',{...cfg,allow_guests:true}),true);
 assert.equal(mayCreate(guest,'general',{...cfg,enabled:false}),false);
 assert.equal(ticketChannelName({status:'open',ticket_number:5},'help'),'help-0005');
});
test('only explicitly selected roles can view an otherwise private channel',()=>{
 const view=1n,ow=(id,type,allow=[],deny=[])=>({id,type,allow:new Set(allow),deny:new Set(deny)});
 const entries=[ow('guild',0,[],[view]),ow('owner',1,[view]),ow('bot',1,[view]),ow('customer',1,[view]),ow('support',0,[view])];
 const channel={type:0,guildId:'guild',permissionOverwrites:{cache:new Map(entries.map(e=>[e.id,e]))}};
 assert.equal(privateOverwrites(channel,'guild','bot','owner','customer',view,['support']),true);
 assert.equal(privateOverwrites(channel,'guild','bot','owner','customer',view,['other']),false);
 channel.permissionOverwrites.cache.set('support',ow('support',1,[view]));
 assert.equal(privateOverwrites(channel,'guild','bot','owner','customer',view,['support']),false);
});

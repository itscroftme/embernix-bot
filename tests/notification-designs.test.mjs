import test from 'node:test';
import assert from 'node:assert/strict';
import {buildNotification,ticketMessage} from '../notification-data.mjs';
import {https,image} from '../notification-ui.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [customer,resource,category,order,review,release,blog,ticket,first,reply,addon]=Array.from({length:11},(_,i)=>id(i+1));
const avatar='https://cdn.discordapp.com/avatars/1345741108457635860/abcdefabcdefabcdefabcdefabcdefab.webp';
const fixture={
 profiles:[{id:customer,username:'mehmood',avatar_url:avatar,created_at:'2026-12-25T00:00:00Z',moderation_status:'active'}],
 products:[{id:resource,title:'Ather Tebex Website',slug:'ather-tebex-website',category_id:category,summary:'Premium theme',cover_url:'https://www.embernix.org/cover.jpg',price_cents:2000,license:'Standard',published:true,demo_url:'https://ather.embernix.org',docs_url:'https://docs.embernix.org'}],
 categories:[{id:category,name:'Tebex',slug:'tebex'}],
 orders:[{id:order,user_id:customer,provider:'paddle',provider_environment:'live',status:'paid',currency:'USD',total_cents:2500,discount_cents:500,coupon_code:'SAVE',payment_review:null}],
 order_items:[{id:id(21),order_id:order,product_id:resource,title:'Ather Tebex Website',price_cents:2000},{id:id(22),order_id:order,addon_id:addon,title:'Ather Add-on',price_cents:1000}],
 software_addons:[{id:addon,product_id:resource,title:'Ather Add-on',price_cents:1000}],
 reviews:[{id:review,user_id:customer,product_id:resource,username:'mehmood',rating:5,body:'Best theme ever! @everyone `test`',visible:true}],
 product_releases:[{id:release,product_id:resource,version:'1.2.0',notes:'Notes',notes_json:{type:'doc',content:[{type:'heading',content:[{type:'text',text:'New features'}]},{type:'paragraph',content:[{type:'text',text:'Updated checkout'}]}]}}],
 blog_posts:[{id:blog,title:'Design news',slug:'design-news',excerpt:'New designs',body:'Hello world',author:'Embernix',published:true,cover_url:'https://www.embernix.org/blog.jpg'}],
 blog_post_tags:[{post_id:blog,blog_tags:{name:'Design'}}],
 support_tickets:[{id:ticket,user_id:customer,ticket_number:23,subject:'Setup help',category:'technical',status:'open'}],
 support_ticket_messages:[{id:first,ticket_id:ticket,message_number:1,author_role:'customer',author_id:customer,body:'Help me install.'},{id:reply,ticket_id:ticket,message_number:2,author_role:'admin',body:'Here is the solution.'}],
 discord_accounts:[],discord_ticket_inbound:[]
};
function fakeDb(data=fixture){return {auth:{admin:{getUserById:async()=>({data:{user:{email:'customer@example.invalid',email_confirmed_at:'2026-12-25'}}})}},from(table){
 assert.notEqual(table,'discord_accounts','Avatar lookups must not be needed');
 let rows=[...(data[table]??[])],single=false;
 const q={select(columns){if(table==='profiles')assert.doesNotMatch(columns,/avatar_url/);return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},lt(k,v){rows=rows.filter(r=>r[k]<v);return q},order(k,o){rows.sort((a,b)=>String(a[k]).localeCompare(String(b[k]))*(o?.ascending===false?-1:1));return q},limit(n){rows=rows.slice(0,n);return q},maybeSingle(){single=true;return q},then(resolve){return Promise.resolve({data:single?rows[0]??null:rows,error:null}).then(resolve)}};
 return q;
}}}
const cases=[['purchase',order+':'+resource],['registration',customer],['review',review],['product_publication',resource],['product_update',release],['blog_publication',blog],['refund',order],['payment_error',order],['support_ticket',ticket],['support_reply',reply]];
const flatten=cs=>cs.flatMap(c=>[c,...flatten(c.components??[])]);
const texts=payload=>flatten(payload.components).filter(c=>c.type===10).map(c=>c.content).join('\n');
function validate(payload){
 assert.equal(payload.flags,32768);
 assert.equal(payload.embeds,undefined);assert.equal(payload.content,undefined);
 assert.deepEqual(payload.allowedMentions,{parse:[]});
 const container=payload.components.at(-1);assert.equal(container.type,17);assert.equal(container.accent_color,0xA78BFA);
 const all=flatten(payload.components);
 assert.ok(all.every(c=>c.type!==9&&c.type!==11&&!c.accessory),"No notification may render a right-side accessory");
 assert.ok(!JSON.stringify(payload).includes(avatar),"Customer/brand avatar URL leaked into notification");
 assert.ok(all.length<=40);
 assert.equal(container.components.at(-1).type,1);
 for(const c of all){if(c.type===10)assert.ok(c.content.length>0&&c.content.length<=4000);if(c.type===9)assert.ok(c.components.length>=1&&c.components.length<=3);if(c.type===1)assert.ok(c.components.length<=5);if(c.type===2&&c.style===5)assert.match(c.url,/^https:\/\//);}
 assert.doesNotMatch(texts(payload),/Embernix · Today/);
}
for(const [event,key] of cases){test('CH '+event,async()=>{const p=await buildNotification(fakeDb(),{event,dedupe_key:key},{supportDetail:true,brandAvatar:avatar});validate(p);if(event==='review'){assert.match(texts(p),/Best theme ever/);assert.doesNotMatch(texts(p),/\x60\x60\x60|^>/m);}if(['product_publication','blog_publication'].includes(event))assert.ok(flatten(p.components).some(c=>c.type===12));else assert.ok(!flatten(p.components).some(c=>c.type===12));});}
for(const [event,key] of cases.filter(([e])=>['purchase','registration','review','refund','payment_error'].includes(e))){test('DM '+event,async()=>{const p=await buildNotification(fakeDb(),{event,dedupe_key:key},{dm:true,brandAvatar:avatar});validate(p);if(event==='purchase')assert.match(texts(p),/\$25\.00 USD/);if(event==='registration')assert.match(texts(p),/customer@example\.invalid/);if(event==='refund')assert.match(texts(p),/Order total/);});}
test('private ticket actions and public summary',async()=>{const p=await ticketMessage(fakeDb(),fixture.support_tickets[0],fixture.support_ticket_messages[0],{actions:true});validate(p);assert.ok(flatten(p.components).some(c=>c.custom_id==='en:ticket:closed:'+ticket));const q=await buildNotification(fakeDb(),{event:'support_ticket',dedupe_key:ticket});assert.doesNotMatch(texts(q),/Setup help|Help me install|mehmood/);});
test('hidden review, sandbox purchase and Discord-origin reply skipped',async()=>{assert.equal(await buildNotification(fakeDb({...fixture,reviews:[{...fixture.reviews[0],visible:false}]}),{event:'review',dedupe_key:review}),null);assert.equal(await buildNotification(fakeDb({...fixture,orders:[{...fixture.orders[0],provider_environment:'sandbox'}]}),{event:'purchase',dedupe_key:order}),null);assert.equal(await buildNotification(fakeDb({...fixture,discord_ticket_inbound:[{message_id:reply}]}),{event:'support_reply',dedupe_key:reply}),null);});
test('add-on links, unsafe URLs and empty optional links',async()=>{const p=await buildNotification(fakeDb(),{event:'purchase',dedupe_key:order+':addon:'+addon});assert.match(texts(p),/Ather Add-on/);assert.equal(https(''),null);assert.equal(https('javascript:alert(1)'),null);assert.equal(image('https://untrusted.invalid/image.jpg'),null);});

test('ticket customer reply and status card remain text-only',async()=>{
 for(const payload of [
  await ticketMessage(fakeDb(),fixture.support_tickets[0],{...fixture.support_ticket_messages[1],author_role:'customer'},{actions:true}),
  await ticketMessage(fakeDb(),fixture.support_tickets[0],null,{statusEvent:true,actions:true})
 ]) {validate(payload);assert.ok(!flatten(payload.components).some(c=>c.type===12));}
});
test('obsolete preview rows never read data or render a message',async()=>{
 const trap={from(){throw Error('Unexpected database access');}};
 for(const row of [{event:'purchase',dedupe_key:'embernix-preview:old',payload:{}},{event:'review',dedupe_key:review,payload:{preview_schema:1}}]){
  assert.equal(await buildNotification(trap,row),null);
 }
});
test('cover galleries disappear when a real cover is not available',async()=>{
 for(const [event,key,table] of [['product_publication',resource,'products'],['blog_publication',blog,'blog_posts']]){
  const payload=await buildNotification(fakeDb({...fixture,[table]:fixture[table].map(r=>({...r,cover_url:null}))}),{event,dedupe_key:key},{brandAvatar:avatar});
  validate(payload);assert.ok(!flatten(payload.components).some(c=>c.type===12));
 }
});

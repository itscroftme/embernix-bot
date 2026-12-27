import {NOTIFICATION_RENDERER_REVISION,SITE,uuid,plain,safeText,siteLink,money,date,titleCase,link,ticketButton,message,stars} from './notification-ui.mjs';

if(NOTIFICATION_RENDERER_REVISION!=='FL03-R3')throw new Error('Notification renderer version mismatch: replace both notification-ui.mjs and notification-data.mjs.');

async function one(db,table,id,columns='*'){
 if(!uuid(id))return null;
 const {data,error}=await db.from(table).select(columns).eq('id',id).maybeSingle();
 if(error)throw error;return data;
}
async function optional(fn){try{return await fn();}catch{return null;}}
async function query(q){const {data,error}=await q;if(error)throw error;return data;}
const shortId=id=>uuid(id)?'#'+id.slice(0,8).toUpperCase():null;
const admin=(kind,id)=>uuid(id)?SITE+'/admin/'+kind+'/'+id:null;
const orders=SITE+'/admin/orders', reviews=SITE+'/admin/reviews';
const customerLink=id=>link('View customer',admin('customers',id));
const orderLink=id=>link('View order',admin('orders',id));
const readResource=url=>link('View resource',siteLink(url));
const provider=p=>p==='free'?'Free':p==='paddle'?'Paddle':p==='whop'?'Whop':null;
const safeEventUrl=p=>siteLink(p?.url);
const profileColumns='id,username,created_at,moderation_status';
const productColumns='id,title,slug,category_id,summary,cover_url,price_cents,license,published,demo_url,docs_url';
const orderColumns='id,user_id,provider,provider_environment,status,currency,total_cents,discount_cents,coupon_code,payment_review';
const reviewColumns='id,user_id,product_id,username,rating,body,visible';
const releaseColumns='id,product_id,version,notes,notes_json';
const ticketColumns='id,ticket_number,subject,category,status,user_id,discord_creator_name';

async function profile(db,id){
 return one(db,'profiles',id,profileColumns);
}
async function product(db,id){
 const p=await one(db,'products',id,productColumns);if(!p)return null;
 const c=await one(db,'categories',p.category_id,'name,slug');
 return {...p,category:c?.name,url:c?.slug&&p.slug?SITE+'/products/'+encodeURIComponent(c.slug)+'/'+encodeURIComponent(p.slug):null};
}
function resourceButtons(p,extra=false){
 return [readResource(p?.url),link('Live demo',p?.demo_url),extra?link('Documentation',p?.docs_url):null];
}
// Preserve actual heading and list structure, escape arbitrary user/editor Markdown.
export function richText(doc){
 let count=0;
 function walk(n,depth=0){
  if(!n||typeof n!=='object'||depth>20||++count>1800)return '';
  if(n.type==='text')return safeText(n.text,2000);
  if(n.type==='hardBreak')return '\n';
  const kids=Array.isArray(n.content)?n.content:[],body=kids.map(x=>walk(x,depth+1)).join('');
  if(n.type==='heading')return '\n\n**'+body.trim()+'**\n';
  if(n.type==='paragraph'||n.type==='blockquote')return body.trim()+'\n\n';
  if(n.type==='listItem')return '- '+body.trim().replace(/\n{2,}/g,'\n')+'\n';
  if(n.type==='bulletList'||n.type==='orderedList')return body.trimEnd()+'\n';
  return body;
 }
 return walk(doc).trim().replace(/\n{3,}/g,'\n\n').slice(0,3000);
}
export function ticketText(body){
 if(typeof body!=='string')return '';
 if(!body.startsWith('EMBRICH1:'))return body;
 try{let n=0;const walk=x=>{if(!x||++n>1800)return '';if(typeof x.text==='string')return x.text;if(x.type==='hardBreak')return '\n';return (x.content??[]).map(walk).join('')+(['paragraph','heading','listItem'].includes(x.type)?'\n':'');};return walk(JSON.parse(body.slice(9))).trim()||'View ticket for formatted content.';}
 catch{return 'View ticket for formatted content.';}
}
function status(order){return order?titleCase(order.status):null;}
async function orderData(db,id){
 const o=await one(db,'orders',id,orderColumns);if(!o)return null;
 const [p,items]=await Promise.all([profile(db,o.user_id),query(db.from('order_items').select('id,product_id,addon_id,title,price_cents,revoked_at').eq('order_id',id).order('id').limit(50))]);
 return {o,p,items:items??[]};
}
function itemFor(items,key){const which=key[1]==='addon'||key[1]==='item'?key[2]:key[1];return items.find(i=>i.product_id===which||i.addon_id===which)??null;}
async function purchase(db,row,dm){
 const p=row.payload??{},key=String(row.dedupe_key).split(':'),id=key[0];
 const data=await orderData(db,id);if(!data)return null;
 const {o,p:cus,items}=data;
 if(o.provider_environment==='sandbox'||o.status!=='paid')return null;
 const item=itemFor(items,key);
 if(!dm){
  const pr=await product(db,item?.product_id??(item?.addon_id?null:key[1]));
  // Add-on links lead to their parent product, not a fake add-on page.
  const addon=item?.addon_id?await one(db,'software_addons',item.addon_id,'product_id,title,price_cents'):null;
  const parent=addon?await product(db,addon.product_id):null;
  const resource=pr??parent;
  return message({title:o.provider==='free'?'New free resource claim':'New purchase',subtitle:o.provider==='free'?'A customer has claimed a resource.':'A new resource has been purchased.',separator:true,values:[['Customer',cus?.username],['Resource',item?.title??p.title??pr?.title],['Category',resource?.category],['Product price',money(item?.price_cents??addon?.price_cents??pr?.price_cents)]],buttons:resourceButtons(resource??{url:safeEventUrl(p)})});
 }
 const names=items.map(i=>i.title).filter(Boolean);
 const summary=names.length>1?names.length+' items':names[0]??p.title;
 return message({title:o.provider==='free'?'New free resource claim':'New purchase',subtitle:'A customer has completed a purchase.',values:[['Customer',cus?.username],[names.length>1?'Resources':'Resource',summary],['Amount paid',o.total_cents===0?'0.00 '+o.currency:money(o.total_cents,o.currency)],['Provider',provider(o.provider)],['Order',shortId(id)],['Status',status(o)],['Discount',o.discount_cents>0?money(o.discount_cents,o.currency):null],['Coupon',o.coupon_code]],blocks:names.length>1?[{label:'Purchased items',body:names.slice(0,20).map(x=>'• '+x).join('\n')+(names.length>20?'\n… View order for all items.':''),limit:800}]:[],buttons:[orderLink(id),customerLink(o.user_id)]});
}
async function registration(db,row,dm){
 const p=await profile(db,row.dedupe_key);if(!p)return null;
 let auth=null;
 if(dm&&db.auth?.admin?.getUserById){auth=await optional(async()=>{const {data,error}=await db.auth.admin.getUserById(p.id);if(error)throw error;return data?.user;});}
 return message({title:'New customer',subtitle:'A new account has been registered.',values:dm?[['Username',p.username],['Account status',titleCase(p.moderation_status)],['Registered',date(p.created_at)],['Verification',auth?(auth.email_confirmed_at?'Verified':'Pending'):null],['Email address',auth?.email]]:[['Username',p.username],['Joined',date(p.created_at)]],buttons:dm?[customerLink(p.id)]:[link('Visit Embernix',SITE)]});
}
async function review(db,row,dm){
 const r=await one(db,'reviews',row.dedupe_key,reviewColumns);
 if(!r?.visible)return null;
 const [p,cus]=await Promise.all([product(db,r.product_id),profile(db,r.user_id)]);
 return message({title:'New customer review',stars:stars(r.rating),values:[['Customer',r.username??cus?.username],['Resource',p?.title??row.payload?.title]],blocks:[{label:'Review',body:plain(r.body,350),limit:350}],buttons:dm?[link('Manage review',reviews),customerLink(r.user_id)]:[readResource(p?.url??safeEventUrl(row.payload))]});
}
async function publication(db,row){
 const p=await product(db,row.dedupe_key);if(!p?.published)return null;
 const r=await optional(()=>query(db.from('product_releases').select('version').eq('product_id',p.id).order('created_at',{ascending:false}).limit(1).maybeSingle()));
 return message({announcement:'A new resource has been published.',publisher:'Embernix',title:p.title,subtitle:p.summary,values:[['Category',p.category],['Price',money(p.price_cents)],['Version',r?.version],['License',p.license]],cover:p.cover_url,buttons:resourceButtons(p,true)});
}
async function update(db,row){
 const r=await one(db,'product_releases',row.payload?.release_id??row.dedupe_key,releaseColumns);
 if(!r)return null;const p=await product(db,r.product_id);if(!p?.published)return null;
 const rich=richText(r.notes_json);
 return message({announcement:'A resource has been updated.',publisher:'Embernix',title:p.title,values:[['Version',r.version],['Category',p.category]],blocks:[{label:'Changelog',body:rich||plain(r.notes,2500),markdown:!!rich,limit:2500}],buttons:[readResource(p.url),link('Download update',SITE+'/account/purchases')]});
}
async function blog(db,row){
 const p=await one(db,'blog_posts',row.dedupe_key,'id,title,slug,excerpt,body,body_json,cover_url,author,published');
 if(!p?.published)return null;
 const tags=await optional(()=>query(db.from('blog_post_tags').select('blog_tags(name)').eq('post_id',p.id).limit(4)));
 const tag=tags?.map(x=>Array.isArray(x.blog_tags)?x.blog_tags[0]?.name:x.blog_tags?.name).filter(Boolean).join(', ');
 const extracted=ticketText('EMBRICH1:'+JSON.stringify(p.body_json));
 const content=extracted==='View ticket for formatted content.'?(p.body||''):extracted,words=content.trim().split(/\s+/).filter(Boolean).length;
 return message({announcement:'A new article has been published.',publisher:p.author||'Embernix',title:p.title,subtitle:p.excerpt,values:[['Tags',tag],['Reading time',words?Math.max(1,Math.ceil(words/220))+' min':null]],cover:p.cover_url,buttons:[link('Read article',SITE+'/blog/'+encodeURIComponent(p.slug)),link('Explore blog',SITE+'/blog')]});
}
async function commerceAlert(db,row){
 const key=String(row.dedupe_key).split(':'),id=key[0],data=await orderData(db,id);
 if(!data)return message({title:row.event==='refund'?'Refund recorded':'Payment requires attention',subtitle:'Review the order in the administration dashboard.',buttons:[link('View orders',orders)]});
 const {o,p,items}=data;
 if(o.provider_environment==='sandbox')return null;
 const isRefund=row.event==='refund',isItem=key[1]==='item';
 const item=isItem?itemFor(items,key):null;
 const names=isItem?item?.title:items.map(i=>i.title).filter(Boolean).slice(0,5).join(', ');
 const actualStatus=isRefund?(isItem?'Item refunded':status(o)):status(o);
 const issue=isRefund?null:o.status==='failed'?'Payment could not be completed.':o.status==='disputed'?'The payment is disputed.':o.payment_review?'Payment requires manual review.':'Review payment details in the administration dashboard.';
 // Refund amount isn't persisted in the supplied schema. An order total is not a refund total.
 return message({title:isRefund?'Refund processed':'Payment requires attention',subtitle:isRefund?(isItem?'An order item was refunded.':'A customer transaction was refunded.'):'A customer transaction encountered an issue.',values:[['Customer',p?.username],['Resource',names],['Order total',money(o.total_cents,o.currency)],['Provider',provider(o.provider)],['Order',shortId(id)],['Status',actualStatus],['Environment',!isRefund?titleCase(o.provider_environment):null]],blocks:issue?[{label:'Issue',body:issue}]:[],buttons:[link(isRefund?'View order':'Inspect order',admin('orders',id)),customerLink(o.user_id)]});
}
export async function ticketMessage(db,t,m,{statusEvent=false,actions=false,shared=false,deliveryId,customerClose=true,customerReopen=true}={}){
 const cus=await profile(db,t.user_id);
 const earlier=m?await query(db.from('support_ticket_messages').select('id').eq('ticket_id',t.id).lt('message_number',m.message_number).limit(1)):[];
 const isReply=!!earlier?.length;
 return message({title:actions&&!statusEvent&&!isReply?t.subject:statusEvent?'Support ticket status updated':isReply?'New support reply':'New support ticket',subtitle:statusEvent?'Ticket status synchronized.':isReply?'A reply has been posted to a support ticket.':'A customer has opened a support ticket.',values:[['Customer',cus?.username??t.discord_creator_name],['Ticket','#'+t.ticket_number],isReply?['Replied by',m.author_role==='admin'?'Embernix Support':'Customer']:['Category',titleCase(t.category)],['Status',titleCase(t.status)],...(actions?[['Assigned to',t.assigned_to?t.assigned_name||'Support staff':'Unassigned']]:[])],blocks:[{label:'Subject',body:t.subject},...(m?[{label:isReply?'Reply':'Message',body:ticketText(m.body),limit:2400}]:[])],buttons:[shared?(t.user_id?link('View on website',SITE+'/account/tickets/'+t.id):null):link('View ticket',admin('tickets',t.id)),actions?ticketButton(t.id,t.status,deliveryId):null,actions&&t.status!=='closed'?{type:2,style:2,label:t.assigned_to?'Unclaim':'Claim',custom_id:'en:ticket:'+(t.assigned_to?'unclaim':'claim')+':'+t.id}:null]});
}
async function support(db,row,detail){
 const isReply=row.event==='support_reply',m=isReply?await one(db,'support_ticket_messages',row.payload?.message_id??row.dedupe_key,'id,ticket_id,message_number,author_role,author_id,body'):null;
 // Discord-origin messages are already visible in their dedicated ticket channel.
 if(m&&await query(db.from('discord_ticket_inbound').select('message_id').eq('message_id',m.id).maybeSingle()))return null;
 const t=await one(db,'support_tickets',isReply?(m?.ticket_id??row.payload?.ticket_id):(row.payload?.ticket_id??row.dedupe_key),ticketColumns);
 if(!t)return null;
 if(!detail)return message({publisher:'Embernix Support',title:isReply?'New support reply':'New support ticket',values:[['Ticket','#'+t.ticket_number],['Status',titleCase(t.status)]],buttons:[link('View ticket',admin('tickets',t.id))]});
 const first=m??await query(db.from('support_ticket_messages').select('id,ticket_id,message_number,author_role,author_id,body').eq('ticket_id',t.id).order('message_number').limit(1).maybeSingle());
 return ticketMessage(db,t,first);
}
export async function buildNotification(db,row,{dm=false,supportDetail=false}={}){
 // Reject obsolete synthetic rows. Production only reads committed real records.
 if(String(row.dedupe_key??'').startsWith('embernix-preview:')||row.payload?.preview_schema===1)return null;
 const event=row.event;
 if(dm&&!['purchase','registration','review','refund','payment_error'].includes(event))return null;
 switch(event){
  case 'purchase':return purchase(db,row,dm);
  case 'registration':return registration(db,row,dm);
  case 'review':return review(db,row,dm);
  case 'product_publication':return publication(db,row);
  case 'product_update':return update(db,row);
  case 'blog_publication':return blog(db,row);
  case 'refund':case 'payment_error':return commerceAlert(db,row);
  case 'support_ticket':case 'support_reply':return support(db,row,supportDetail);
  default:return null;
 }
}

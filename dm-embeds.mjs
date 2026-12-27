import {ticketText} from './notifications.mjs';
const site='https://www.embernix.org';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const text=(v,n=1024)=>typeof v==='string'?v.trim().slice(0,n):'';
const money=(c,currency)=>Number.isSafeInteger(c)&&c>=0&&/^[A-Z]{3}$/.test(currency)?`${currency} ${(c/100).toFixed(2)}`:'';
async function one(db,table,columns,id){if(!uuid(id))return null;const {data,error}=await db.from(table).select(columns).eq('id',id).maybeSingle();if(error)throw error;return data;}
export async function personalEmbed(db,row){
 const p=row.payload??{}, key=String(row.dedupe_key??'').split(':'), id=key[0];
 const titles={purchase:'New purchase',registration:'New customer registration',review:'New customer review',refund:'Refund processed',payment_error:'Payment requires attention'};
 const e={color:0xA78BFA,title:titles[row.event]??'Embernix notification',footer:{text:'Embernix · Personal notification'},timestamp:row.created_at,fields:[]};
 const field=(name,value,inline=true)=>{const v=text(value);if(v)e.fields.push({name,value:v,inline});};
 if(row.event==='registration'){
 const profile=await one(db,'profiles','username',id);e.description='A new customer joined Embernix.';field('Customer',profile?.username??p.author??p.customer);if(uuid(id))e.url=`${site}/admin/customers/${id}`;
 }else if(row.event==='review'){
 const r=await one(db,'reviews','username,rating,body,product_id,visible',id);
 e.description=r?.visible?text(ticketText(r.body),2000):r?'Review is no longer public.':text(p.description,2000)||'A customer submitted a review.';
 field('Product',p.title);field('Customer',r?.username??p.author);if(r&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5)field('Rating','★'.repeat(r.rating)+'☆'.repeat(5-r.rating)+` · ${r.rating}/5`);
 try{const u=new URL(p.url);if(u.origin===site&&u.pathname.startsWith('/products/'))e.url=u.href;}catch{}
 }else{
 const order=await one(db,'orders','user_id,provider,provider_environment,currency,total_cents,status',id);
 if(order){const profile=await one(db,'profiles','username',order.user_id);field('Customer',profile?.username);field('Provider',order.provider);e.url=`${site}/admin/orders/${id}`;}
 if(row.event==='purchase'){
 e.description=order?.provider==='free'?'A customer claimed a free resource.':'A customer acquired a resource.';
 field(key[1]==='addon'?'Add-on':'Product',p.title);if(key[1]==='addon')field('Parent product',p.product);field('Order total',order?money(order.total_cents,order.currency):'');
 }else if(row.event==='refund'){
 e.description=key[1]==='item'?text(p.description,1500)||'Item access was revoked.':'An order refund was recorded. Open the order for refund details.';
 }else{e.description='A payment failure or review requires your attention. Open the order for details.';field('Current status',order?.status);}
 }
 if(!e.fields.length)delete e.fields;if(!e.timestamp||!Number.isFinite(Date.parse(e.timestamp)))delete e.timestamp;return e;
}

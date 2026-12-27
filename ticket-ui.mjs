import {SITE,link,message,safeText} from './notification-ui.mjs';

export const categories = [
 {value:'general',label:'General inquiry',description:'General questions and pre-sale inquiries.'},
 {value:'technical',label:'Product / technical support',description:'Installation, configuration and product issues.'},
 {value:'billing',label:'Billing & payments',description:'Purchases, payment issues and refunds.'},
 {value:'downloads',label:'Downloads & access',description:'Product access, licenses and downloads.'}
];
export const isSnowflake=v=>typeof v==='string'&&/^\d{17,20}$/.test(v);
export const validCategory=v=>categories.some(c=>c.value===v);
export const mayCreate=(identity,category,cfg={})=>!!identity?.eligible&&cfg.enabled!==false&&validCategory(category)&&(cfg.allow_guests!==false||!!identity.user_id)&&(cfg.categories??categories).some(c=>c.value===category&&c.enabled!==false);
export const ticketChannelName=(t,prefix='ticket')=>(t.status==='closed'?'closed-':prefix+'-')+String(t.ticket_number).padStart(4,'0');
export function ticketPanel(cfg={}){
 const visible=(cfg.categories??categories).filter(c=>c.enabled!==false);
 const result=message({title:cfg.panel_title??'Embernix Support',subtitle:cfg.panel_description??'Need assistance with our products or your account? Open a support ticket and our team will assist you.',blocks:visible.map(c=>({label:c.label,body:c.description})),buttons:[link('Knowledge Base',SITE+'/kb'),link('Website Support',SITE+'/support')]});
 // A native select row before the resource link row, inside the existing text-only container.
 const container=result.components.find(c=>c.type===17);
 if(/^#[0-9a-f]{6}$/i.test(cfg.accent??''))container.accent_color=parseInt(cfg.accent.slice(1),16);
 const select={type:1,components:[{type:3,custom_id:'en:ticket-panel:category',placeholder:'Select a support category',min_values:1,max_values:1,options:visible.map(c=>({value:c.value,label:c.label,description:c.description,...(c.emoji?{emoji:{name:c.emoji}}:{})}))}]};
 const last=container.components.findIndex(c=>c.type===1);
 container.components.splice(last<0?container.components.length:last,0,select);
 return result;
}
export function ticketModal(category){
 if(!validCategory(category))throw Error('Invalid ticket category');
 return {custom_id:'en:ticket-panel:create:'+category,title:'Create support ticket',components:[
  {type:1,components:[{type:4,custom_id:'subject',label:'Subject',style:1,min_length:3,max_length:120,required:true,placeholder:'Briefly summarize your issue'}]},
  {type:1,components:[{type:4,custom_id:'body',label:'Describe your issue',style:2,min_length:1,max_length:2000,required:true,placeholder:'Tell us how we can help. Do not include passwords or payment card details.'}]}
 ]};
}
export function safeTicketError(e){
 const m=e?.message??'';
 if(m.includes('Ticket already claimed'))return 'This ticket is already claimed.';
 if(m.includes('Only the assignee'))return 'Only the assignee or an administrator may unclaim this ticket.';
 if(m.includes('Customer action disabled'))return 'This action is restricted to staff.';
 if(m.includes('Category unavailable')||m.includes('Discord tickets disabled'))return 'This ticket option is no longer available.';
 if(m.includes('Screenshot')||m.includes('Invalid attachment'))return 'Use one PNG, JPEG or WebP screenshot up to 2 MB.';
 if(m.includes('Linked account required'))return 'Connect your Discord account through Embernix before opening this type of ticket.';
 if(m.includes('Account restricted'))return 'Your account is not eligible for support through Discord. Check your account status and email verification.';
 if(m.includes('Ticket creation limit')||m.includes('Guest ticket limit'))return 'You have reached the ticket limit. Please use your existing tickets or try again later.';
 if(m.includes('Invalid ticket details'))return 'Enter a valid subject and description.';
 if(m.includes('Invalid reply')||m.includes('Reply limit'))return 'The ticket may be closed, or the reply limit has been reached.';
 return 'Unable to complete this ticket action. Please try again or contact support on the website.';
}
export function customerDisplayName(user){
 return (String(user?.globalName||user?.username||'Discord user').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,80)||'Discord user');
}

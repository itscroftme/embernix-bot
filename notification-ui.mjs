// Native Discord Components V2. No embed/content fields may accompany flag 32768.
export const SITE='https://www.embernix.org';
const ACCENT=0xA78BFA;
export const NOTIFICATION_RENDERER_REVISION='FL03-R3';
export const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export const trim=(v,n=300)=>typeof v==='string'?v.trim().slice(0,n):'';
export function plain(v,n=300){
 const s=typeof v==='string'?v.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim():'';
 return s.length>n?s.slice(0,n-1).trimEnd()+'…':s;
}
export function safeText(v,n=300){
 return plain(v,n).replace(/[\\`*_~|<>\[\]()#!]/g,'\\$&').replace(/@/g,'@\u200b');
}
const code=v=>'`'+plain(String(v),160).replace(/[`\r\n]/g,' ')+'`';
export function https(v){
 if(typeof v!=='string'||!v.trim()||v.length>2048)return null;
 try{const u=new URL(v.trim(),SITE);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
export function siteLink(v){
 const url=https(v);return url&&['www.embernix.org','embernix.org'].includes(new URL(url).hostname)?url:null;
}
export function image(v,storage=process.env.SUPABASE_URL){
 const url=https(v);if(!url)return null;
 const u=new URL(url);let host;try{host=new URL(storage).host;}catch{}
 if(['www.embernix.org','embernix.org','cdn.discordapp.com','media.discordapp.net'].includes(u.host))return url;
 if(u.host===host&&u.pathname.startsWith('/storage/v1/object/public/'))return url;
 return null;
}
export const money=(v,c='USD')=>Number.isSafeInteger(v)&&v>=0&&/^[A-Z]{3}$/.test(c)?(v===0?'Free':c==='USD'?'$'+(v/100).toFixed(2)+' USD':c+' '+(v/100).toFixed(2)):null;
export const date=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toISOString().slice(0,10):null;
export const titleCase=v=>typeof v==='string'?v.replace(/_/g,' ').replace(/\b\w/g,x=>x.toUpperCase()):null;
const display=content=>({type:10,content});
const heading=t=>'## '+safeText(t,180);
// Native, invisible spacers: no artificial blank text components or borders.
const gap=()=>({type:14,divider:false,spacing:1});
export const link=(label,url)=>{const u=https(url);return u?{type:2,style:5,label,url:u}:null;};
export const ticketButton=(id,status,deliveryId)=>uuid(id)?{type:2,style:2,label:status==='closed'?'Reopen ticket':'Close ticket',custom_id:'en:ticket:'+(status==='closed'?'open':'closed')+':'+id+(deliveryId?':'+deliveryId:'')}:null;
// Components V2 cannot render real grid columns. Use two-line paired text
// displays with bounded typographic spacing; keep long values on their own
// lines rather than inserting a huge unbreakable string or a code table.
const IDENTIFIERS=new Set(['Order','Ticket','Coupon','Version']);
const COLUMN_START=16; // approximate em units, not CSS pixels
function width(value,{bold=false,mono=false}={}){
 let n=0;
 for(const ch of value){
  if(mono){n+=.62;continue;}
  if(ch===' ')n+=.28;
  else if(/[ilI1.,:;!|'’]/.test(ch))n+=.29;
  else if(/[WM@%&]/.test(ch))n+=.86;
  else if(/[A-Z0-9]/.test(ch))n+=.63;
  else if(/[a-z]/.test(ch))n+=.51;
  else if(ch.charCodeAt(0)>127)n+=.95;
  else n+=.55;
 }
 return n*(bold?1.06:1)+(mono ? .35 : 0);
}
function field(label,value){
 if(value===null||value===undefined||value==='')return null;
 const raw=plain(String(value),160).replace(/\s+/g,' ');
 if(!raw)return null;
 const isId=IDENTIFIERS.has(label);
 // Only known identifiers are styled as code. Ordinary text is escaped and
 // email is left copyable, with mentions disabled at the message level.
 const escaped=safeText(raw,160);
 const formatted=isId?code(raw):label==='Email address'?escaped.replace(/@\u200b/g,'@'):escaped;
 return {
  label:'**'+safeText(label,80)+'**',
  value:formatted,
  labelWidth:width(label,{bold:true}),
  valueWidth:width(raw,{mono:isId})
 };
}
// En-spaces are breakable. The small bounded gap approximates alignment of
// label and value lines in Discord's proportional font without forcing the
// entire row into one unbreakable block.
function pad(w){return '\u2002'.repeat(Math.max(3,Math.min(32,Math.round((COLUMN_START-w)*2))));}
function single(f){return display(f.label+'\n'+f.value);}
export function pairedFields(pairs){
 const result=[];
 // Chunk before filtering so missing values do not reshuffle semantic pairs.
 for(let i=0;i<pairs.length;i+=2){
  const a=field(...pairs[i]);
  const b=pairs[i+1]?field(...pairs[i+1]):null;
  if(!a&&!b)continue;
  if(!a||!b){result.push(single(a??b));continue;}
  const left=Math.max(a.labelWidth,a.valueWidth);
  const right=Math.max(b.labelWidth,b.valueWidth);
  if(left>COLUMN_START-1.5||right>20){
   // Keep order, but give a long label/text room to wrap naturally.
   result.push(single(a),single(b));
   continue;
  }
  result.push(display(a.label+pad(a.labelWidth)+b.label+'\n'+a.value+pad(a.valueWidth)+b.value));
 }
 return result;
}
export function message({announcement,publisher,title,subtitle,stars,values=[],blocks=[],cover,buttons=[]}){
 const components=[];
 if(publisher){
  const emoji=process.env.DISCORD_BRAND_EMOJI;
  components.push(display((/^<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>$/.test(emoji??'')?emoji+' ':'')+'**'+safeText(publisher,80)+'**'));
 }
 const top=[display(heading(title))];
 if(subtitle)top.push(display(safeText(subtitle,400)));
 if(stars)top.push(display(stars));
 // All notification headers are text-first. Never emit a Section/Thumbnail
 // accessory, even if an older caller passes an avatar in its options.
 components.push(...top);
 const details=pairedFields(values);
 if(details.length){
  components.push(gap());
  // Blank lines separate the paired rows while keeping related metadata in
  // one Text Display (and the overall rich component count compact).
  components.push(display(details.map(row=>row.content).join('\n\n')));
 }
 for(const b of blocks){
  if(!b?.body)continue;
  // Long review/support prose stays plain. The changelog is trusted only
  // after passing through the editor document's escaping renderer.
  const body=b.markdown?b.body:safeText(b.body,b.limit??500);
  if(!body)continue;
  components.push(gap());
  components.push(display((b.label?'**'+safeText(b.label,80)+'**\n':'')+body.slice(0,3400)));
 }
 const media=image(cover);
 if(media){
  components.push(gap());
  components.push({type:12,items:[{media:{url:media},description:'Resource cover'}]});
 }
 const actions=buttons.filter(Boolean).slice(0,5);
 if(actions.length){
  components.push(gap());
  components.push({type:1,components:actions});
 }
 return {flags:32768,components:[...(announcement?[display(safeText(announcement,200))]:[]),{type:17,accent_color:ACCENT,components}],allowedMentions:{parse:[]}};
}
export const stars=n=>Number.isInteger(n)&&n>=1&&n<=5?'★'.repeat(n)+'☆'.repeat(5-n)+' · '+n+'/5':null;

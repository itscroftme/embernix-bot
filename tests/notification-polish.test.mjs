import test from 'node:test';
import assert from 'node:assert/strict';
import {NOTIFICATION_RENDERER_REVISION,pairedFields,message,stars,link} from '../notification-ui.mjs';
import {richText} from '../notification-data.mjs';
const fields=[['Customer','AlexMorgan'],['Resource','Ather Tebex Website'],['Amount paid','$24.98 USD'],['Provider','Paddle'],['Order','#B2931048'],['Status','Paid'],['Discount','$5.00 USD'],['Coupon','EMBER5']];
test('paired labels over values; real identifiers only use code',()=>{
 const rows=pairedFields(fields);
 assert.equal(rows.length,4);
 assert.match(rows[0].content,/^\*\*Customer\*\*\u2002{3,}\*\*Resource\*\*\nAlexMorgan\u2002{3,}Ather Tebex Website$/);
 assert.match(rows[1].content,/\*\*Amount paid\*\*\u2002{3,}\*\*Provider\*\*\n\$24\.98 USD\u2002{3,}Paddle$/);
 assert.match(rows[2].content,/`#B2931048`\u2002{3,}Paid/);
 assert.match(rows[3].content,/\$5\.00 USD\u2002{3,}`EMBER5`/);
 assert.doesNotMatch(rows[0].content+rows[1].content,/`/);
 assert.equal(stars(5),'★★★★★ · 5/5');
});
test('long fields gracefully become full width without losing values',()=>{
 const name='A long resource name with many words intended to wrap across narrow devices';
 const rows=pairedFields([['Customer','AlexMorgan'],['Resource',name],['Order','#12345678'],['Status','Paid']]);
 assert.equal(rows.length,3);
 assert.match(rows[0].content,/AlexMorgan/);
 assert.match(rows[1].content,new RegExp(name));
 assert.match(rows[2].content,/\*\*Order\*\*\u2002{3,}\*\*Status\*\*/);
});
test('missing optional fields preserve pair positions and plain email is copyable',()=>{
 const rows=pairedFields([['Username','AlexMorgan'],['Account status',null],['Registered','2026-12-26'],['Verification','Verified'],['Email address','alex@example.invalid']]);
 assert.equal(rows.length,3);
 assert.equal(rows[0].content,'**Username**\nAlexMorgan');
 assert.match(rows[1].content,/\*\*Registered\*\*\u2002{3,}\*\*Verification\*\*/);
 assert.equal(rows[2].content,'**Email address**\nalex@example.invalid');
});
test('text-first container ignores legacy avatar, preserving cover and internal buttons',()=>{
 const value=message({title:'New purchase',subtitle:'A new resource has been purchased.',avatar:'https://cdn.discordapp.com/embed/avatars/2.png',values:fields,blocks:[{label:'Review',body:'Good theme!'}],cover:'https://www.embernix.org/og-image.png',buttons:[link('View resource','https://www.embernix.org/products')]});
 const c=value.components.at(-1);
 assert.equal(c.type,17);
 assert.equal(c.accent_color,0xA78BFA);
 assert.equal(c.components[0].type,10);
 assert.match(c.components[0].content,/^## New purchase/);
 assert.equal(c.components[1].type,10);
 assert.equal(c.components[2].type,14); // one normal text header spacer
 assert.match(c.components[3].content,/\n\n\*\*Amount paid\*\*/);
 assert.ok(!c.components.some(x=>x.type===9||x.type===11||x.accessory));
 assert.ok(c.components.some(x=>x.type===12));
 assert.ok(c.components.filter(x=>x.type===14).every(x=>x.divider===false&&x.spacing===1));
 assert.equal(c.components.at(-2).type,14);
 assert.equal(c.components.at(-1).type,1);
 assert.equal(c.components.at(-1).components[0].label,'View resource');
 assert.deepEqual(value.allowedMentions,{parse:[]});
});
test('proper changelog category spacing without gaps between consecutive bullets',()=>{
 const t=text=>({type:'text',text});
 const p=text=>({type:'paragraph',content:[t(text)]});
 const h=text=>({type:'heading',content:[t(text)]});
 const list=items=>({type:'bulletList',content:items.map(x=>({type:'listItem',content:[p(x)]}))});
 const result=richText({type:'doc',content:[h('New features'),list(['A','B']),h('Improvements'),list(['C','D']),h('Fixes'),p('E')]});
 assert.equal(result,'**New features**\n- A\n- B\n\n**Improvements**\n- C\n- D\n\n**Fixes**\nE');
});

test('correct renderer revision installed',()=>assert.equal(NOTIFICATION_RENDERER_REVISION,'FL03-R3'));

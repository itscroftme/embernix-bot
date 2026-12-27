import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectImage,attachToPayload,fetchScreenshot,MAX_ATTACHMENT} from '../ticket-attachments.mjs';
import {ticketPanel} from '../ticket-ui.mjs';
const png=Buffer.alloc(32);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
test('signature and size checks; filename sanitized; private payload embeds native file',()=>{
 assert.deepEqual(inspectImage(png,'../ weird"name.png'),{ext:'png',mime:'image/png',filename:'____weird_name.png'});
 assert.throws(()=>inspectImage(Buffer.from('<svg>'), 'file.png'),/Invalid attachment/);
 assert.throws(()=>inspectImage(Buffer.alloc(MAX_ATTACHMENT+1),'large.png'),/limit/);
 const p=attachToPayload(ticketPanel(),png,'capture.png');
 assert.equal(p.flags,32768);
 assert.equal(p.components[0].components.find(c=>c.type===13).file.url,'attachment://capture.png');
 assert.equal(p.files[0].name,'capture.png');
 assert.deepEqual(p.files[0].attachment,png);
});
test('rejects external URLs and oversized Discord attachments before network access',async()=>{
 await assert.rejects(()=>fetchScreenshot({url:'https://example.com/attachments/1/file.png',size:30}),/Invalid attachment/);
 await assert.rejects(()=>fetchScreenshot({url:'https://cdn.discordapp.com/attachments/1/file.png',size:MAX_ATTACHMENT+1}),/Invalid attachment/);
});

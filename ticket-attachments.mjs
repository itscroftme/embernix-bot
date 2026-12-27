export const MAX_ATTACHMENT=2*1024*1024;
export function inspectImage(bytes,name){
 const b=Buffer.from(bytes);
 if(!b.length||b.length>MAX_ATTACHMENT)throw Error('Screenshot exceeds limit');
 const kind=b.length>=24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?['png','image/png']:b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255?['jpg','image/jpeg']:b.length>=16&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'?['webp','image/webp']:null;
 if(!kind)throw Error('Invalid attachment');
 const [ext,mime]=kind,base=String(name??'screenshot').replace(/\.[^.]*$/,'').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,80)||'screenshot';
 return {ext,mime,filename:base+'.'+ext};
}
export async function fetchScreenshot(a){
 if(!a||!Number.isSafeInteger(a.size)||a.size<1||a.size>MAX_ATTACHMENT)throw Error('Invalid attachment');
 const u=new URL(a.url);
 if(u.protocol!=='https:'||u.username||u.password||!['cdn.discordapp.com','media.discordapp.net'].includes(u.host)||!u.pathname.startsWith('/attachments/'))throw Error('Invalid attachment');
 const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!r.ok||!r.body)throw Error('Screenshot download failed');
 const reader=r.body.getReader(),chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_ATTACHMENT)throw Error('Screenshot exceeds limit');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
 const bytes=Buffer.concat(chunks);if(bytes.length!==a.size)throw Error('Screenshot size mismatch');
 return {bytes,...inspectImage(bytes,a.name)};
}
export function attachToPayload(payload,bytes,filename){
 const container=payload.components.find(c=>c.type===17);
 if(!container||!(/^[A-Za-z0-9_.-]{1,100}$/).test(filename))throw Error('Invalid attachment');
 const index=container.components.findIndex(c=>c.type===1);
 container.components.splice(index<0?container.components.length:index,0,{type:13,file:{url:'attachment://'+filename}});
 return {...payload,files:[{attachment:bytes,name:filename}]};
}

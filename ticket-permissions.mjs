// Discord GuildText = 0, member permission overwrite = 1.
// Guild administrators retain Discord's inherent administrator access.
export function privateOverwrites(channel,guildId,botId,ownerId,participantId,viewChannel,roleIds=[]){
 if(channel?.type!==0||channel.guildId!==guildId)return false;
 const everyone=channel.permissionOverwrites.cache.get(guildId);
 if(!everyone?.deny.has(viewChannel)||everyone.allow.has(viewChannel))return false;
 const permitted=new Set([botId,ownerId,participantId].filter(Boolean));
 for(const o of channel.permissionOverwrites.cache.values()){
  if(o.allow.has(viewChannel)&&!((permitted.has(o.id)&&o.type===1)||(o.type===0&&o.id!==guildId&&roleIds.includes(o.id))))return false;
 }
 return true;
}

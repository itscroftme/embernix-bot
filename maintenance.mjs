// Uses the bot's existing server-only Supabase service-role client.
// Never logs tokens, user IDs, queue payloads or OAuth state hashes.
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export async function runMaintenanceOnce(db) {
  const {data,error} = await db.rpc('run_database_maintenance',{p_apply:true});
  if(error) throw new Error('Maintenance RPC failed: '+(error.code??'unknown'));
  if(data?.status==='busy') return {status:'busy'};
  if(data?.status!=='ok'||data.mode!=='apply') throw new Error('Invalid maintenance response');
  const oauth=data.oauth;
  if(!oauth||![oauth.expired_before,oauth.deleted,oauth.expired_remaining].every(
    n=>Number.isSafeInteger(n)&&n>=0
  )||oauth.deleted>500) throw new Error('Invalid OAuth cleanup summary');
  const queues=data.queues??{};
  const failed=['notification','dm','ticket_outbox'].reduce((sum,name)=>{
    const n=queues[name]?.failed??0;
    return sum+(Number.isSafeInteger(n)&&n>=0?n:0);
  },0);
  return {status:'ok',deleted:oauth.deleted,remaining:oauth.expired_remaining,failed};
}

export function startMaintenanceWorker(db) {
  let stopped=false;
  let timer;
  const schedule=delay=>{
    if(!stopped){timer=setTimeout(run,delay);timer.unref();}
  };
  async function run(){
    let next=DAY;
    try{
      const result=await runMaintenanceOnce(db);
      if(result.status==='busy'){next=HOUR;return;}
      console.log('[maintenance] Expired OAuth states removed:',result.deleted,
        'remaining:',result.remaining,'failed Discord jobs (preserved):',result.failed);
      if(result.remaining>0)next=HOUR;
    }catch{
      // Do not expose arbitrary errors or request payloads in bot logs.
      console.error('[maintenance] Run failed; will retry in one hour.');
      next=HOUR;
    }finally{schedule(next);}
  }
  // Keep maintenance off the startup critical path.
  schedule(60_000);
  return ()=>{stopped=true;clearTimeout(timer);};
}

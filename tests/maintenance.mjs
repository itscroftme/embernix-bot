import assert from 'node:assert/strict';
import {runMaintenanceOnce} from '../maintenance.mjs';
const db = data => ({rpc:async(name,args)=>{
  assert.equal(name,'run_database_maintenance');
  assert.deepEqual(args,{p_apply:true});
  return {data,error:null};
}});
const valid={status:'ok',mode:'apply',oauth:{expired_before:3,deleted:3,expired_remaining:0},
  queues:{notification:{failed:1},dm:{failed:0},ticket_outbox:{failed:2}}};
assert.deepEqual(await runMaintenanceOnce(db(valid)),{status:'ok',deleted:3,remaining:0,failed:3});
assert.deepEqual(await runMaintenanceOnce(db({status:'busy'})),{status:'busy'});
await assert.rejects(runMaintenanceOnce(db({...valid,mode:'preview'})));
await assert.rejects(runMaintenanceOnce(db({...valid,oauth:{...valid.oauth,deleted:501}})));
await assert.rejects(runMaintenanceOnce({rpc:async()=>({error:{code:'42501'}})}));
console.log('Maintenance worker: 5 response checks passed.');

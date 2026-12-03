import {spawnSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
const modes=['base','legacy','pr']
const tests=['backend-contract.mjs','inline-investigation-backend.mjs','inline-investigation-replay.mjs']
mkdirSync('artifacts/tag-host-matrix',{recursive:true})
for(const mode of modes)for(const test of tests){
 const result=spawnSync(process.execPath,['tests/'+test],{env:{...process.env,STUDIO_TAG_HOST_MODE:mode},encoding:'utf8',maxBuffer:16*1024*1024})
 const log=`artifacts/tag-host-matrix/${mode}-${test}.log`
 writeFileSync(log,(result.stdout||'')+(result.stderr||''))
 if(result.status!==0){console.error(`FAIL ${mode} ${test}: ${log}`);console.error((result.stderr||'').slice(-2500));process.exit(result.status||1)}
 console.log(`PASS ${mode}: ${test}`)
}

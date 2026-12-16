const C=require('./lib/core'),fs=require('fs')
const caps=JSON.parse(fs.readFileSync('/workspace/bitcoinpodsearch-live/pristine/src/captions.json'))
;(async()=>{let n=0;for(const [id,u] of Object.entries(caps)){if(!u.includes('podcast.hodljuice.app'))continue;try{const rows=await C.readTranscript(u,20000);fs.writeFileSync('deploy/tx/'+id+'.json',JSON.stringify(rows));n++}catch(e){console.log('fail',id,e.message)}}console.log('baked',n)})()

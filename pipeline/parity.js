const C=require('./lib/core'),zlib=require('zlib'),fs=require('fs')
const S='/tmp/site/'
const [[shows,eps]]=[C.gunzip(fs.readFileSync(S+'catalog.bin'))]
const wb=zlib.gunzipSync(fs.readFileSync(S+'terms.bin')),words=new Int32Array(wb.buffer,wb.byteOffset,wb.length/4)
const caps=JSON.parse(fs.readFileSync(S+'captions.json'))
;(async()=>{
 let ok=0,bad=0
 for(const id of ['9-8983171d8c63','3-d2ac7bc41a05','22-'+Object.keys(caps).find(k=>k.startsWith('22-')).slice(3),'83-371881558786'].slice(0,3)){
  const e=eps.find(e=>e[0]===id); if(!e){console.log('no ep',id);continue}
  const [,, , , , , , start,end]=e
  const base=Array.from(words.slice(+start,+end))
  let rows;try{rows=await C.readTranscript(caps[id])}catch(err){console.log(id,'fetch fail',err.message);continue}
  const mine=C.wordsFromRows(rows)
  let same=base.length===mine.length&&base.every((v,i)=>v===mine[i])
  console.log(id,'base',base.length,'mine',mine.length,'identical',same)
  if(!same){let i=0;while(i<base.length&&base[i]===mine[i])i++;console.log(' first diff at',i,base.slice(i,i+6),mine.slice(i,i+6),base.slice(0,6),mine.slice(0,6))}
 }
})()

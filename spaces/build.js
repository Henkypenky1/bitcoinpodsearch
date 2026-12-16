// Builds the Spaces part of Bitcoin Pod Search into spaces/site/:
//   spaces.bin  gzip JSON [shows, episodes, chunkNames]  (episode = [id,show,date,title,link,link,notes,start,end], offsets relative to the concatenated chunks)
//   sw1.bin, sw2.bin ...  gzip Int32 word streams (same hashing/time-marker format as terms.bin); sealed chunks never change, so they deploy by sha
//   tx/x-<sid>.txt  timestamped transcript the /api/excerpt function reads (SRT-style blocks)
//   captions.json  production captions + an entry per Space pointing at its tx file
//   covers/<show>.jpg
// State (episode order and chunk membership) lives in spaces/state.json so offsets stay stable between runs.
const fs=require('fs'),zlib=require('zlib'),path=require('path'),crypto=require('crypto')
const C=require('../pipeline/lib/core')
const D=__dirname,OUT=D+'/site/',ORIGIN='https://www.bitcoinpodsearch.com'
const CHUNK_GZ_LIMIT=3e6
const shows=JSON.parse(fs.readFileSync(D+'/shows.json'))
const statePath=D+'/state.json'
const state=fs.existsSync(statePath)?JSON.parse(fs.readFileSync(statePath)):{chunks:[]}
fs.mkdirSync(OUT+'tx',{recursive:true});fs.mkdirSync(OUT+'covers',{recursive:true})
const ptDate=ts=>new Date(ts*1000).toLocaleDateString('en-CA',{timeZone:'America/Los_Angeles'}).replaceAll('-','')
const hh=t=>Math.floor(t/3600)+':'+String(Math.floor(t/60)%60).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
// collect finished transcripts
const ready={}
for(const sid of fs.readdirSync(D+'/eps')){
 const f=D+'/eps/'+sid+'/transcript.json';if(!fs.existsSync(f))continue
 let m;try{m=JSON.parse(fs.readFileSync(D+'/meta/'+sid+'.json'))}catch{continue}
 const tr=JSON.parse(fs.readFileSync(f))
 if(process.env.ONLY&&!process.env.ONLY.split(',').includes(tr.show))continue
 ready['x-'+sid]={sid,tr,m}
}
// append new episodes (oldest first) to the state's last chunk, sealing chunks that got big
const known=new Set(state.chunks.flatMap(c=>c.ids))
const fresh=Object.keys(ready).filter(id=>!known.has(id)).sort((a,b)=>(+ready[a].m.release_timestamp||0)-(+ready[b].m.release_timestamp||0))
const rowsOf=id=>{const seen=new Set();return ready[id].tr.rows.map(([t,x])=>[Math.floor(t),String(x).trim()]).filter(([t,x])=>x&&!seen.has(t+x)&&seen.add(t+x)).sort((a,b)=>a[0]-b[0])}
const wordsOf=id=>C.wordsFromRows(rowsOf(id))
const gzWords=ids=>zlib.gzipSync(Buffer.from(new Int32Array(ids.flatMap(wordsOf)).buffer),{level:9})
for(const id of fresh){
 let last=state.chunks.at(-1)
 if(!last||last.sealed){last={name:'sw'+(state.chunks.length+1),ids:[]};state.chunks.push(last)}
 last.ids.push(id)
}
const last=state.chunks.at(-1)
if(last&&!last.sealed&&gzWords(last.ids).length>CHUNK_GZ_LIMIT)last.sealed=true   // next new episode starts a new chunk
// write chunks + episodes
const showMap=Object.fromEntries(shows.map(s=>[s.key,s.name])),eps=[];let off=0
for(const c of state.chunks){
 const words=[]
 for(const id of c.ids){
  if(!ready[id])throw Error('missing transcript for '+id)
  const {sid,m}=ready[id],w=wordsOf(id),k=ready[id].tr.show
  const names=(m.description||'').replace(/^Twitter Space participated by /,'')
  const notes=('X Space hosted by @'+m.uploader_id+(names?'. With '+names:'')).slice(0,350)
  const title=(m.title||'').replace(/\s+/g,' ').trim()
  const url='https://x.com/i/spaces/'+sid
  eps.push([id,k,ptDate(+m.release_timestamp||+m.timestamp),title,url,url,notes,off+words.length,off+words.length+w.length])
  for(const x of w)words.push(x)
 }
 fs.writeFileSync(OUT+c.name+'.bin',zlib.gzipSync(Buffer.from(new Int32Array(words).buffer),{level:9}))
 off+=words.length
}
fs.writeFileSync(OUT+'spaces.bin',zlib.gzipSync(Buffer.from(JSON.stringify([showMap,eps,state.chunks.map(c=>c.name)])),{level:9}))
// transcripts for /api/excerpt
const caps=Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(D+'/base/captions.json'))).filter(([k])=>!k.startsWith('x-')))
for(const id of Object.keys(ready)){
 if(!state.chunks.some(c=>c.ids.includes(id)))continue
 const rows=rowsOf(id)
 fs.writeFileSync(OUT+'tx/'+id+'.txt',rows.map(([t,x])=>hh(t)+'.0 --> '+hh(t+1)+'.0\n'+x.replace(/\n+/g,' ')).join('\n\n')+'\n')
 caps[id]=ORIGIN+'/tx/'+id+'.txt'
}
fs.writeFileSync(OUT+'captions.json',JSON.stringify(caps))
fs.writeFileSync(statePath,JSON.stringify(state,null,1))
const sha=f=>crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')
console.log('episodes',eps.length,'new',fresh.length,'words',off,'chunks',state.chunks.map(c=>c.name+':'+c.ids.length+(c.sealed?'(sealed)':'')).join(' '))
for(const s of shows){const e=eps.filter(x=>x[1]===s.key);if(e.length)console.log(s.key,s.name,e.length,e.map(x=>x[2]).sort()[0],e.map(x=>x[2]).sort().at(-1))}

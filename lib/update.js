// Incremental index update: finds new episodes in each show's RSS feed and builds a "delta" on top of the base index.
const C=require('./core'),crypto=require('crypto'),zlib=require('zlib')
const LOOKBACK_DAYS=10,MAX_NEW=250
const dayStr=d=>d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,'0')+String(d.getUTCDate()).padStart(2,'0')
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const x=items[i++];try{await fn(x)}catch{}}}))}
// base: {shows, episodes}; feeds: {k:{feed}}; state: {episodes:[], captions:{}, pending:{}, words:number[]}
async function update({base,feeds,state,now=new Date(),budgetMs=200000,log=()=>{}}){
 const t0=Date.now(),left=()=>budgetMs-(Date.now()-t0)
 const known=new Set(base.episodes.map(e=>e[0]));for(const e of state.episodes)known.add(e[0])
 const trShows=new Set(base.episodes.filter(e=>e[8]>e[7]).map(e=>e[1]));for(const e of state.episodes)if(e[8]>e[7])trShows.add(e[1])
 const since=dayStr(new Date(now.getTime()-LOOKBACK_DAYS*864e5)),today=dayStr(new Date(now.getTime()+864e5))
 const found=[],stats={feeds:0,feedErrors:0,newEpisodes:0,transcripts:0,transcriptErrors:0}
 await pool(Object.entries(feeds),12,async([k,f])=>{
  if(left()<15000)return
  stats.feeds++
  let p;try{p=C.parseFeed(await C.get(f.feed,15000))}catch(e){stats.feedErrors++;log('feed fail',k,e.message);return}
  for(const it of p.items){
   if(it.date<since||it.date>today)continue
   const id=k+'-'+crypto.createHash('sha1').update(it.guid||it.audio).digest('hex').slice(0,12)
   if(known.has(id))continue
   known.add(id)
   found.push({id,k,it,link:it.link||p.link||''})
  }
 })
 found.sort((a,b)=>b.it.date.localeCompare(a.it.date));found.length=Math.min(found.length,MAX_NEW)
 const added=[]
 for(const {id,k,it,link} of found){
  const tu=C.pickTranscript(it.tr)
  state.episodes.push([id,k,it.date,it.title,it.audio,link,it.desc.slice(0,350),0,0]);added.push(id)
  if(tu)state.pending[id]={u:tu,d:it.date}
  stats.newEpisodes++
 }
 // transcripts: new episodes plus retries for recent ones that did not have one yet
 const byId=new Map(state.episodes.map(e=>[e[0],e]))
 const todo=Object.entries(state.pending).filter(([id,p])=>!state.captions[id]&&p.d>=dayStr(new Date(now.getTime()-5*864e5)))
 await pool(todo,6,async([id,p])=>{
  if(left()<4000)return
  try{
   const rows=await C.readTranscript(p.u,10000)
   if(!rows.length)throw Error('empty')
   const w=C.wordsFromRows(rows),e=byId.get(id)
   e[7]=state.words.length;for(const x of w)state.words.push(x);e[8]=state.words.length
   state.captions[id]=p.u;delete state.pending[id];stats.transcripts++
  }catch(err){stats.transcriptErrors++;log('transcript fail',id,err.message)}
 })
 for(const [id,p] of Object.entries(state.pending))if(p.d<dayStr(new Date(now.getTime()-5*864e5)))delete state.pending[id]
 stats.added=added;stats.ms=Date.now()-t0
 return stats
}
const packWords=w=>zlib.gzipSync(Buffer.from(new Int32Array(w).buffer))
const unpackWords=b=>{const u=zlib.gunzipSync(b);return Array.from(new Int32Array(u.buffer,u.byteOffset,u.length/4))}
module.exports={update,packWords,unpackWords}

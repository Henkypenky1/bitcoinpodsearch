const C=require('./lib/core'),fs=require('fs')
const [shows,eps]=C.gunzip(fs.readFileSync('/tmp/site/catalog.bin'))
const by={};for(const e of eps)(by[e[1]]??=[]).push(e)
const j=async u=>(await fetch(u,{headers:{'user-agent':C.UA},signal:AbortSignal.timeout(15000)})).json()
async function cands(k,name){
 const set=new Map()
 const L=by[k],m=L[0][5].match(/apple\.com\/podcast\/id(\d+)/)
 try{if(m){const d=await j('https://itunes.apple.com/lookup?id='+m[1]);for(const r of d.results)if(r.feedUrl)set.set(r.feedUrl,'apple-id')}}catch{}
 try{const d=await j('https://itunes.apple.com/search?media=podcast&entity=podcast&limit=8&term='+encodeURIComponent(name));for(const r of d.results)if(r.feedUrl)set.set(r.feedUrl,'search')}catch{}
 if(k==='126')set.set('https://media.rss.com/about-bitcoin-podcast/feed.xml','guess');if(k==='148')set.set('https://letscast.fm/podcasts/einfach-bitcoin-podcast/feed','guess')
 const f=L[0][4].match(/feeds\.fountain\.fm\/[A-Za-z0-9]+/);if(f)set.set('https://'+f[0],'fountain')
 return [...set.keys()]
}
async function score(feed,k){
 try{
  const x=await C.get(feed,15000),p=C.parseFeed(x)
  const titles=new Set(by[k].map(e=>e[3])),auds=new Set(by[k].map(e=>C.audioKey(e[4])))
  let hit=0;for(const it of p.items.slice(0,60))if(titles.has(it.title)||auds.has(C.audioKey(it.audio))||by[k].some(e=>e[4].includes(C.audioKey(it.audio).split('/').pop())&&C.audioKey(it.audio).split('/').pop().length>8))hit++
  return {hit,n:p.items.length,newest:p.items[0]?.date}
 }catch(e){return {hit:0,err:e.message}}
}
;(async()=>{
 const out=JSON.parse(fs.readFileSync('feeds-found.json')),bad=[]
 const ks=Object.keys(shows).filter(k=>!out[k])
 let i=0
 await Promise.all(Array.from({length:1},async()=>{
  while(i<ks.length){const k=ks[i++];await new Promise(r=>setTimeout(r,3000));const cs=await cands(k,shows[k]);let best=null
   for(const f of cs){const sc=await score(f,k);if(!best||sc.hit>best.hit)best={feed:f,...sc}}
   if(best&&best.hit>0)out[k]={name:shows[k],feed:best.feed,hit:best.hit,newest:best.newest};else bad.push([k,shows[k],cs.length,best&&best.err])
  }
 }))
 fs.writeFileSync('feeds-found.json',JSON.stringify(out,null,1))
 console.log('found',Object.keys(out).length,'of',ks.length);console.log('missing',JSON.stringify(bad))
})()

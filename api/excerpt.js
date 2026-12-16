const sources=require('../captions.json')
const ORIGIN='https://www.bitcoinpodsearch.com'
const ALLOW=/^https:\/\/(www\.)?bitcoinpodsearch\.com$/
// Hosts that block datacenter requests (Cloudflare challenge): their transcripts are pre-saved as /tx/<id>.json
const BLOCKED=['podcast.hodljuice.app']
const UA='Mozilla/5.0 (compatible; BitcoinPodSearch/1.0; +https://www.bitcoinpodsearch.com)'
const cache=new Map()
let delta={at:0,captions:{}}
async function extra(){
 if(Date.now()-delta.at<600000)return delta.captions
 delta.at=Date.now()
 try{
  const base='https://'+process.env.BLOB_READ_WRITE_TOKEN.split('_')[3].toLowerCase()+'.public.blob.vercel-storage.com/'
  const r=await fetch(base+'delta.json',{signal:AbortSignal.timeout(5000)})
  if(r.ok)delta.captions=(await r.json()).captions||{}
 }catch{}
 return delta.captions
}
function parse(text,url){
 if(url.split('?')[0].endsWith('.json')){try{const j=JSON.parse(text);if(j.segments)return j.segments.map(s=>[Math.floor(s.start),s.text])}catch{}}
 const rows=[]
 for(const block of text.replaceAll('\r','').split(/\n\s*\n/)){
  const m=block.match(/(?:(\d+):)?(\d\d):(\d\d)[,.]\d+\s+-->[^\n]*\n([\s\S]+)/)
  if(m)rows.push([3600*(+m[1]||0)+60*m[2]+Number(m[3]),m[4].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()])
 }
 return rows
}
async function read(id,url){
 if(BLOCKED.some(h=>url.includes(h))){
  const res=await fetch(ORIGIN+'/tx/'+id+'.json',{signal:AbortSignal.timeout(6500)})
  if(!res.ok)throw Error()
  return res.json()
 }
 const res=await fetch(url,{headers:{'user-agent':UA},signal:AbortSignal.timeout(6500)})
 if(!res.ok)throw Error()
 return parse(await res.text(),url)
}
module.exports=async(req,res)=>{
 const o=req.headers.origin
 if(o&&ALLOW.test(o))res.setHeader('Access-Control-Allow-Origin',o)
 res.setHeader('Vary','Origin')
 const {id,t}=req.query
 if(typeof id!=='string'||typeof t!=='string'||!/^\d{1,6}$/.test(t))return res.status(404).end()
 let url=Object.hasOwn(sources,id)?sources[id]:null
 if(!url){const e=await extra();if(Object.hasOwn(e,id))url=e[id]}
 if(!url)return res.status(404).end()
 try{
  if(!cache.has(id)){
   if(cache.size>=30)cache.delete(cache.keys().next().value)
   cache.set(id,read(id,url))
  }
  const rows=await cache.get(id),i=rows.findIndex(r=>r[0]===Number(t))
  if(i<0)return res.status(404).end()
  const text=rows.slice(i,i+10).map(r=>r[1]).join(' ').slice(0,1200)
  res.setHeader('Cache-Control','public, s-maxage=86400')
  res.json({text,url})
 }catch{cache.delete(id);res.status(502).end()}
}

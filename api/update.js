// Daily cron (Vercel Cron, Hobby: once a day). Finds new episodes in each show's RSS feed, tokenises available
// transcripts, and stores the result as a "delta" in Vercel Blob. The site merges the delta into the static index.
const {put}=require('@vercel/blob')
const C=require('../lib/core'),U=require('../lib/update'),feeds=require('../feeds.json')
const ORIGIN='https://www.bitcoinpodsearch.com'
const blobBase=()=>'https://'+process.env.BLOB_READ_WRITE_TOKEN.split('_')[3].toLowerCase()+'.public.blob.vercel-storage.com/'
async function load(name,binary){try{return await C.get(blobBase()+name+'?cb='+Date.now(),15000,binary)}catch{return null}}
module.exports=async(req,res)=>{
 if(!process.env.CRON_SECRET||req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return res.status(401).end()
 try{
  const [shows,episodes]=C.gunzip(await C.get(ORIGIN+'/catalog.bin',30000,true))
  const prev=await load('delta.json'),prevTerms=await load('delta-terms.bin',true)
  const state=prev?JSON.parse(prev):{episodes:[],captions:{},pending:{}}
  state.words=prevTerms?U.unpackWords(prevTerms):[]
  const stats=await U.update({base:{shows,episodes},feeds,state,budgetMs:52000,log:(...a)=>console.log(...a)})
  const opts={access:'public',allowOverwrite:true,addRandomSuffix:false,cacheControlMaxAge:60}
  await put('delta.json',JSON.stringify({v:1,updated:new Date().toISOString(),episodes:state.episodes,captions:state.captions,pending:state.pending}),{...opts,contentType:'application/json'})
  await put('delta-terms.bin',U.packWords(state.words),{...opts,contentType:'application/octet-stream'})
  console.log('update done',JSON.stringify({...stats,added:stats.added.length}))
  res.json({ok:true,...stats,added:stats.added.length,totalDelta:state.episodes.length})
 }catch(e){console.error('update failed',e);res.status(500).json({ok:false,error:String(e&&e.message)})}
}

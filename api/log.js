// Invisible search-term logger. Receives a search term from the site's own JS, stores one tiny blob per search
// under searches/ in the existing Vercel Blob store. Stores only: term, UTC timestamp, 2-letter country. No IP, no cookies.
const {put}=require('@vercel/blob')
const ORIGIN=/^https:\/\/(www\.)?bitcoinpodsearch\.com$/
const seen=new Map(),hits=new Map()
let minute=0,minuteCount=0
const done=(res)=>{res.setHeader('Cache-Control','no-store');return res.status(204).end()}
module.exports=async(req,res)=>{
 try{
  if(req.method!=='POST')return res.status(405).end()
  const origin=req.headers.origin||''
  if(origin&&!ORIGIN.test(origin))return res.status(403).end()
  if(Number(req.headers['content-length']||0)>2048)return done(res)
  let q=req.body
  if(q&&typeof q==='object'&&!Buffer.isBuffer(q))q=q.q
  if(Buffer.isBuffer(q))q=q.toString('utf8')
  if(typeof q!=='string')return done(res)
  q=q.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().toLowerCase().slice(0,100).trim()
  if(!q)return done(res)
  const now=Date.now()
  // abuse limits (per warm instance, in memory only; the visitor key is never stored)
  const who=String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||'-'
  const h=hits.get(who)||[]
  const recent=h.filter(t=>now-t<60000)
  if(recent.length>=8)return done(res)
  recent.push(now);hits.set(who,recent)
  if(hits.size>2000)hits.clear()
  const dk=who+'|'+q
  if(now-(seen.get(dk)||0)<120000)return done(res)
  seen.set(dk,now)
  if(seen.size>2000)seen.clear()
  if(Math.floor(now/60000)!==minute){minute=Math.floor(now/60000);minuteCount=0}
  if(++minuteCount>30)return done(res)
  let c=String(req.headers['x-vercel-ip-country']||'').toUpperCase()
  if(!/^[A-Z]{2}$/.test(c))c='XX'
  const iso=new Date(now).toISOString()
  const rand=Math.random().toString(36).slice(2,8)
  const name='searches/'+iso.slice(0,10)+'/'+now+'-'+c+'-'+rand+'-'+Buffer.from(q,'utf8').toString('base64url')
  await put(name,JSON.stringify({t:q,ts:iso,c}),{access:'public',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json',cacheControlMaxAge:60})
 }catch(e){console.error('log failed',String(e&&e.message))}
 return done(res)
}

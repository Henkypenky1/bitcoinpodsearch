// Serves the daily delta (new episodes + their transcript tokens) from Vercel Blob, same-origin for the site.
const base=()=>'https://'+process.env.BLOB_READ_WRITE_TOKEN.split('_')[3].toLowerCase()+'.public.blob.vercel-storage.com/'
module.exports=async(req,res)=>{
 const name=req.query.f==='terms'?'delta-terms.bin':req.query.f==='json'?'delta.json':null
 if(!name)return res.status(404).end()
 try{
  const r=await fetch(base()+name,{signal:AbortSignal.timeout(8000)})
  if(!r.ok){res.setHeader('Cache-Control','no-store');return res.status(404).end()}
  res.setHeader('Content-Type',name.endsWith('.json')?'application/json':'application/octet-stream')
  res.setHeader('Cache-Control','public, s-maxage=300, stale-while-revalidate=3600')
  res.send(Buffer.from(await r.arrayBuffer()))
 }catch{res.setHeader('Cache-Control','no-store');res.status(502).end()}
}

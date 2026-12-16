// Owner-only read endpoint: top searches. Authorization: Bearer <CRON_SECRET>. Query: ?days=30&n=50
// Term, time and country are encoded in each blob's pathname, so this only needs list() calls (no per-blob reads).
const {list}=require('@vercel/blob')
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 if(!process.env.CRON_SECRET||req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return res.status(401).end()
 try{
  const days=Math.min(Math.max(parseInt(req.query.days)||30,1),400),n=Math.min(Math.max(parseInt(req.query.n)||50,1),500)
  const since=Date.now()-days*86400000
  const terms=new Map(),countries={},recent=[]
  let total=0,cursor,pages=0
  do{
   const r=await list({prefix:'searches/',cursor,limit:1000})
   for(const b of r.blobs){
    const m=/^searches\/\d{4}-\d\d-\d\d\/(\d+)-([A-Z]{2})-[a-z0-9]+-(.+)$/.exec(b.pathname)
    if(!m||+m[1]<since)continue
    const term=Buffer.from(m[3],'base64url').toString('utf8')
    total++;terms.set(term,(terms.get(term)||0)+1);countries[m[2]]=(countries[m[2]]||0)+1
    recent.push([+m[1],term,m[2]])
   }
   cursor=r.hasMore?r.cursor:undefined
  }while(cursor&&++pages<50)
  recent.sort((a,b)=>b[0]-a[0])
  res.json({days,total,unique:terms.size,top:[...terms].sort((a,b)=>b[1]-a[1]).slice(0,n),countries,recent:recent.slice(0,25).map(([t,q,c])=>({at:new Date(t).toISOString(),q,c}))})
 }catch(e){res.status(500).json({ok:false,error:String(e&&e.message)})}
}

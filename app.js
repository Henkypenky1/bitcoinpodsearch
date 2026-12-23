const $=s=>document.querySelector(s), input=$('input'), player=$('audio'), bar=$('aside'), list=$('#hits'), summaryBox=$('#summary'), more=$('#more')
const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const clock=t=>[Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(x=>String(x).padStart(2,'0')).join(':')
const norm=s=>s.toLowerCase().replace(/[‐‑–—-]/g,' ')
let db,rows=[],page=0,version=0

const show=$('#show'),scope=$('#scope'),sorter=$('#sort')
async function unpack(file,binary=false){
 const r=await fetch(file+'.bin')
 if(!r.ok)throw Error(file)
 const data=new Response(r.body.pipeThrough(new DecompressionStream('gzip')))
 return binary?new Int32Array(await data.arrayBuffer()):data.json()
}
function hash(w){
 let h=2166136261
 for(const c of w)h=Math.imul(h^c.codePointAt(0),16777619)
 return h&2147483647
}
function locate(words,start,end,tokens){
 if(!tokens.length)return -1
 let time=0
 outer:for(let i=start;i<end;i++){
  if(words[i]<0){time=-words[i]-1;continue}
  if(words[i]!==tokens[0])continue
  let j=i
  for(let k=1;k<tokens.length;k++){
   do{j++}while(j<end&&words[j]<0)
   if(j>=end||words[j]!==tokens[k])continue outer
  }
  return time
 }
 return -1
}
let deltaJson
const recentJson=()=>deltaJson??=fetch('/api/delta?f=json').then(r=>{if(!r.ok)throw Error('delta');return r.json()}).catch(e=>{deltaJson=null;throw e})
async function recent(){
 try{
  const [j,b]=await Promise.all([recentJson(),fetch('/api/delta?f=terms')])
  if(!b.ok)return null
  return {j,w:new Int32Array(await new Response(b.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())}
 }catch{return null}
}
async function spaces(){
 try{
  const [s,e,names]=await unpack('spaces'),parts=await Promise.all(names.map(n=>unpack(n,true)))
  const w=new Int32Array(parts.reduce((n,p)=>n+p.length,0));let o=0
  for(const p of parts){w.set(p,o);o+=p.length}
  return {s,e,w}
 }catch{return null}
}
// Full archive (fallback for very short or unusual searches; same results as the split index)
async function load(){
 let [[shows,episodes],data,words,extra,tail,sp]=await Promise.all([unpack('catalog'),unpack('archive'),unpack('terms',true),recent(),unpack('terms2',true).catch(()=>null),spaces()])
 if(tail){const all=new Int32Array(words.length+tail.length);all.set(words);all.set(tail,words.length);words=all}
 if(sp){
  const off=words.length,all=new Int32Array(off+sp.w.length)
  all.set(words);all.set(sp.w,off);words=all
  Object.assign(shows,sp.s)
  episodes=episodes.concat(sp.e.map(e=>e[8]>e[7]?[...e.slice(0,7),e[7]+off,e[8]+off]:[...e.slice(0,7),0,0]))
 }
 if(extra){
  const off=words.length,all=new Int32Array(off+extra.w.length)
  all.set(words);all.set(extra.w,off);words=all
  episodes=episodes.concat(extra.j.episodes.filter(e=>shows[e[1]]).map(e=>e[8]>e[7]?[...e.slice(0,7),e[7]+off,e[8]+off]:[...e.slice(0,7),0,0]))
 }
 shows.op='Bitcoin Optech'
 const chapters=data.flatMap(([date,n,a,cs])=>cs.map(([t,key,title,txt])=>({date,n,a,t,key,title,txt,body:norm(txt),id:date+'-'+key,channel:'op',name:'Bitcoin Optech #'+n})))
 return {episodes,shows,chapters,words}
}
function fullRows(all,term,tokens,sc,pod){
 const rows=[]
 for(const [id,k,date,title,a,link,txt,start,end] of all.episodes){
  if(pod&&k!==pod)continue
  const name=all.shows[k],t=start<end&&sc!=='notes'?locate(all.words,start,end,tokens):-1
  const pos=norm(txt).indexOf(term),heading=norm(title).includes(term)
  if(t<0&&(sc==='spoken'||(!heading&&pos<0)))continue
  rows.push({channel:k,id,date,title,a,link,txt,t,name,pos,score:(t>=0?200:0)+(heading?100:0),tx:start<end})
 }
 if((!pod||pod==='op')&&sc!=='notes')for(const r of all.chapters){
 const pos=r.body.indexOf(term),heading=norm(r.title).includes(term)
 if(pos<0&&(sc==='spoken'||!heading))continue
 rows.push({...r,pos,score:(heading?100:0)+(pos>=0?200:0)})
 }
 return rows
}
// ---- Split index: small shared metadata + packs read with HTTP Range requests (only the pieces a search needs) ----
const pieceCache=new Map()
function gunzip(b){return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(x=>new Uint8Array(x))}
function pieces(file,list,zip=true){
 const want=[],out=list.map(([s,n])=>{
  if(!n)return Promise.resolve(new Uint8Array(0))
  const key=file+':'+s+':'+n
  let p=pieceCache.get(key)
  if(!p){let res,rej;p=new Promise((a,b)=>{res=a;rej=b});p.catch(()=>pieceCache.delete(key));pieceCache.set(key,p);want.push({s,n,res,rej})}
  return p
 })
 want.sort((a,b)=>a.s-b.s)
 for(let i=0;i<want.length;){
  let j=i+1,end=want[i].s+want[i].n
  while(j<want.length&&want[j].s-end<3000&&want[j].s+want[j].n-want[i].s<4e6){end=Math.max(end,want[j].s+want[j].n);j++}
  const group=want.slice(i,j),from=want[i].s
  fetch(file,{headers:{Range:'bytes='+from+'-'+(end-1)}}).then(async r=>{
   if(r.status!==206&&r.status!==200)throw Error(file)
   const b=new Uint8Array(await r.arrayBuffer()),base=r.status===200?0:from
   if(b.length<end-base)throw Error(file)
   for(const g of group){const raw=b.slice(g.s-base,g.s-base+g.n);g.res(zip?gunzip(raw):raw)}
  }).catch(e=>group.forEach(g=>g.rej(e)))
  i=j
 }
 return Promise.all(out)
}
class Rd{constructor(b){this.b=b;this.i=0}
 u(){let v=0,m=1,x;do{x=this.b[this.i++];v+=(x&127)*m;m*=128}while(x&128);return v}
 z(){const v=this.u();return v%2?-(v+1)/2:v/2}
 s(){const n=this.u(),s=new TextDecoder().decode(this.b.subarray(this.i,this.i+n));this.i+=n;return s}}
const offsets=sz=>{const o=[0];for(const s of sz)o.push(o[o.length-1]+s);return o}
function hashUnits(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return h&2147483647}
async function index(p){
 const r=await fetch('/ix/'+p+'-meta.bin')
 if(!r.ok)throw Error(p)
 const m=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()
 let d=0;m.date=m.dd.map(x=>String(d+=x))
 for(const k of ['terms','marks','tri','text','info','ids'])m[k].o=offsets(m[k].sz)
 m.mark=new Map(m.marks.docs.map((d,i)=>[d,i]))
 return m
}
let fast
function split(){
 return fast??=Promise.all([index('b'),index('s'),recent()]).then(([b,s,extra])=>{
  const shows={...b.shows,...s.shows}
  const delta=extra?{w:extra.w,episodes:extra.j.episodes.filter(e=>shows[e[1]]),caps:extra.j.captions||{}}:null
  shows.op='Bitcoin Optech'
  return {b,s,delta,shows}
 }).catch(e=>{fast=null;throw e})
}
function grab(m,k,idx){// pieces of kind k by index, from whichever pack file holds them
 const x=m[k],at=idx.map(i=>{let j=x.p.length-1;while(x.p[j]>i)j--;return [j,x.o[i]-x.o[x.p[j]],x.sz[i]]})
 const out=new Array(at.length),jobs=[]
 for(const j of new Set(at.map(a=>a[0]))){const mine=[];at.forEach((a,n)=>{if(a[0]===j)mine.push(n)});jobs.push(pieces(x.f[j],mine.map(n=>[at[n][1],at[n][2]])).then(r=>r.forEach((b,i)=>out[mine[i]]=b)))}
 return Promise.all(jobs).then(()=>out)
}
// Exact phrase in transcripts: doc -> first position. Rare words are read first; the big lists of common words only if the phrase is still possible
async function spoken(m,tokens){
 const mask=(1<<m.terms.bits)-1,size=h=>m.terms.sz[h&mask],found=new Map()
 const order=tokens.map((h,k)=>[h,k]).sort((a,b)=>size(a[0])-size(b[0])),small=order.filter(x=>size(x[0])<15e4)
 let cand=null
 for(const part of small.length&&small.length<order.length?[small,order.slice(small.length)]:[order]){
  const lists=await postings(m,[...new Set(part.map(x=>x[0]))])
  for(const [h,k] of part){
   const docs=lists.get(h),next=new Map()
   if(!cand){for(const [d,l] of docs)next.set(d,k?l.filter(p=>p>=k).map(p=>p-k):l)}
   else for(const [d,starts] of cand){const l=docs.get(d);if(!l)continue;const x=starts.filter(p=>has(l,p+k));if(x.length)next.set(d,x)}
   cand=next
   if(!cand.size)return found
  }
 }
 for(const [d,l] of cand)if(l.length)found.set(d,l[0])
 return found
}
async function fieldsWith(m,w,pre=false,post=false){
 const mask=(1<<m.tri.bits)-1,cands=[]
 for(let i=0;i+3<=w.length;i++){const b=hashUnits(w.slice(i,i+3))&mask;cands.push(b)}
 const best=cands.reduce((x,y)=>m.tri.sz[y]<m.tri.sz[x]?y:x)
 const [buf]=await grab(m,'tri',[best]),r=new Rd(buf),n=buf.length?r.u():0,ranges=[]
 let prev=''
 for(let i=0;i<n;i++){const c=r.u(),x=prev.slice(0,c)+r.s(),o=r.u(),l=r.u();if(pre?(post?x===w:x.startsWith(w)):post?x.endsWith(w):x.includes(w))ranges.push([o,l]);prev=x}
 const posts=await pieces(m.post.f,ranges,false),set=new Set()
 for(const b of posts){const r=new Rd(b);let fd=0;while(r.i<b.length){fd+=r.u();set.add(fd)}}
 return set
}
async function records(m,ds,kind){
 const x=m[kind],g=d=>d<m.E?Math.floor(d/x.g):Math.ceil(m.E/x.g)+Math.floor((d-m.E)/x.gc)
 const gs=[...new Set(ds.map(g))],bufs=await grab(m,kind,gs),by=new Map()
 const td=new TextDecoder();gs.forEach((i,n)=>by.set(i,JSON.parse(td.decode(bufs[n]))))
 return new Map(ds.map(d=>[d,by.get(g(d))[d<m.E?d%x.g:(d-m.E)%x.gc]]))
}
async function textMatch(m,term){
 const runs=term.match(/[\p{L}\p{N}]+/gu)||[],single=runs.length===1&&runs[0]===term
 const long=runs.filter(r=>r.length>=3)
 if(!long.length)return null
 if(single)return await fieldsWith(m,term)
 // a run after a separator must start a word, a run before one must end a word
 const parts=[...term.matchAll(/[\p{L}\p{N}]+/gu)].filter(x=>x[0].length>=3).map(x=>[x[0],x.index>0,x.index+x[0].length<term.length])
 const sets=await Promise.all([...new Map(parts.map(p=>[p.join(),p])).values()].map(([w,a,b])=>fieldsWith(m,w,a,b)))
 sets.sort((a,b)=>a.size-b.size)
 const cand=[...sets[0]].filter(fd=>sets.every(s=>s.has(fd)))
 const docs=[...new Set(cand.map(fd=>fd>>1))]
 const rec=await records(m,docs,'text'),set=new Set()
 for(const fd of cand){const text=rec.get(fd>>1)[fd&1];if(norm(text||'').indexOf(term)>=0)set.add(fd)}
 return set
}
const matchCache=new Map()
function match(term){
 let p=matchCache.get(term)
 if(!p){
  const tokens=(term.match(/[\p{L}\p{N}]+/gu)||[]).map(hash)
  p=split().then(async ix=>{
   const run=async m=>{const [sp,tx]=await Promise.all([tokens.length&&m.E?spoken(m,tokens):new Map(),textMatch(m,term)]);return tx&&{sp,tx}}
   const [b,s]=await Promise.all([run(ix.b),run(ix.s)])
   return b&&s?{b,s}:null
  })
  p.catch(()=>matchCache.delete(term))
  matchCache.set(term,p)
  if(matchCache.size>40)matchCache.delete(matchCache.keys().next().value)
 }
 return p
}
// ---- Smart search: plain questions, any word order, word forms and Bitcoin synonyms (runs on the same split index) ----
const STOP=new Set(('a an the and or but if so as at by from into onto than then to of in on for with about around regarding is are was were be been being am do does did doing done have has had will would should could can may might must '
+'what whats when where which who whom whose why how i me my we our you your he she him her his they them their it its this that these those there here '
+'say says said saying talk talks talked talking speak speaks speaking spoke discuss discusses discussed discussing mention mentions mentioned mentioning explain explains explained explaining think thinks thought thoughts thinking tell tells told opinion opinions mean means '
+'find show shows give want know hear listen search looking please someone anyone somebody anybody everyone people guest guests episode episodes podcast podcasts clip clips just really actually also not no yes any some vs versus happen happens').split(' '))
// Word families: every form counts as the same word
const FAMILIES=('mine mines mined mining miner miners|bank banks banking banker bankers|custody custodial custodian custodians|compute computes computing computer computers|invest invests investing invested investor investors investment investments|'
+'trade trades trading trader traders|regulate regulates regulated regulation regulations regulator regulators regulatory|tax taxes taxed taxation|inflation inflationary|halving halvings halvening|save saves saving savings saver savers|'
+'lend lends lending lender lenders|borrow borrows borrowing borrowed borrower borrowers|adopt adopts adopting adopted adoption|encrypt encrypts encrypted encryption|capitulate capitulates capitulated capitulating capitulation|censor censored censoring censorship|'
+'decentralize decentralized decentralizing decentralization decentralised decentralisation|centralize centralized centralizing centralization centralised centralisation|volatile volatility|politics political politician politicians|economy economies economic economics economist economists|'
+'predict predicts predicted predicting prediction predictions|retire retires retired retiring retirement|pay pays paying paid payment payments|fork forks forked forking|buy buys buying bought buyer buyers|sell sells selling sold seller sellers|hodl hodls hodling hodler hodlers|scale scales scaling scalability|treasury treasuries').split('|').map(x=>x.split(' '))
// Synonym groups. ~ marks a looser meaning (ranked lower); > is only an expansion, never a trigger
const SYNONYMS=['btc|bitcoin|bitcoins','ln|lightning|lightning network','sat|sats|satoshis|~satoshi','multisig|multi sig|multisignature|multi signature','self custody|self custodial|selfcustody|self custodying','utxo|utxos|unspent transaction output|unspent transaction outputs',
'dca|dollar cost averaging|dollar cost average|dca ing','pow|proof of work','cbdc|cbdcs|central bank digital currency|central bank digital currencies','mstr|microstrategy|micro strategy|~>strategy','saylor|michael saylor','etf|etfs|exchange traded fund|exchange traded funds',
'hw wallet|hw wallets|hardware wallet|hardware wallets|hardware signer|hardware signers|signing device|signing devices|>hww|~cold storage|~cold wallet|~cold wallets','hw|>hardware wallet|>hardware wallets|~>hardware|~>cold storage','kyc|know your customer','ai|artificial intelligence','fed|federal reserve','p2p|peer to peer','op return|opreturn','sbr|strategic bitcoin reserve','defi|decentralized finance','seed phrase|seed phrases|recovery phrase|recovery phrases|~mnemonic|~seed words']
const MAX_FORMS=10,MAX_UNITS=8,NEAR=80
const wordsOf=s=>norm(s).match(/[\p{L}\p{N}]+/gu)||[]
function forms(w){
 const fam=FAMILIES.find(f=>f.includes(w))
 if(fam)return [w,...fam.filter(x=>x!==w)]
 if(w.length<3||/\d/.test(w)||!/^[a-z]+$/.test(w))return [w]
 if(/[^aeiou]ies$/.test(w)&&w.length>4)return [w,w.slice(0,-3)+'y']
 if(/(s|x|ch|sh|z)es$/.test(w)&&w.length>4)return [w,w.slice(0,-2),w.slice(0,-1)]
 if(/s$/.test(w))return /(ss|us|is)$/.test(w)||w.length<4?[w]:[w,w.slice(0,-1)]
 if(/[^aeiou]y$/.test(w))return [w,w.slice(0,-1)+'ies']
 return [w,/(x|ch|sh|z)$/.test(w)?w+'es':w+'s']
}
const TRIGGERS=new Map()
for(const g of SYNONYMS){
 const all=g.split('|').map(x=>({loose:x.startsWith('~'),only:/^~?>/.test(x),text:x.replace(/^~?>?/,'')}))
 for(const a of all)if(!a.only&&!TRIGGERS.has(a.text))TRIGGERS.set(a.text,all.map(b=>({words:b.text.split(' '),loose:b.text!==a.text&&(a.loose||b.loose)})))
}
const contains=(a,b)=>{for(let i=0;i+b.length<=a.length;i++)if(b.every((w,k)=>a[i+k]===w))return true;return false}
function unit(words,known){
 let alts=known?[...known]:forms(words[0]).map(w=>({words:[w],loose:false}))
 if(known&&words.length===1)for(const w of forms(words[0]))alts.push({words:[w],loose:false})
 alts.sort((a,b)=>a.loose-b.loose)
 // a longer phrase adds nothing when a word inside it already counts ("lightning network" / "lightning")
 alts=alts.filter((a,i)=>!alts.some((b,j)=>j!==i&&(!b.loose||a.loose)&&contains(a.words,b.words)&&(b.words.length<a.words.length||j<i)))
 return {key:words.join(' '),strict:false,alts:alts.slice(0,MAX_FORMS)}
}
const planCache=new Map()
function planFor(q){
 let p=planCache.get(q)
 if(!p){p=makePlan(q);planCache.set(q,p);if(planCache.size>20)planCache.delete(planCache.keys().next().value)}
 return p
}
function makePlan(q){
 const quoted=[],rest=q.replace(/["“”„]([^"“”„]*)["“”„]/g,(_,s)=>{if(wordsOf(s).length)quoted.push(s);return ' \n '})
 const clean=s=>norm(s).replace(/["“”„]/g,' ').replace(/\s+/g,' ').trim()
 const loose=clean(rest)
 if(quoted.length===1&&!wordsOf(loose).length){// one quoted phrase: that phrase exactly, nothing else
  return {term:clean(quoted[0]),units:null,re:null}
 }
 const marked=/["“”„]/.test(q),base=marked?clean(q):norm(q)
 const term=base.replace(/[\s?!.,;:]+$/,'')||base
 if(!marked&&wordsOf(q).length<2)return {term,units:null,re:null}
 const units=quoted.map(s=>({key:'"'+clean(s)+'"',strict:true,phrase:clean(s),alts:[{words:wordsOf(s),loose:false}]}))
 for(const part of rest.split('\n')){
  const w=wordsOf(part.replace(/[\p{L}]+['’](?:t|re|ve|ll|d|m)(?![\p{L}])/giu,' ').replace(/['’]s(?![\p{L}])/giu,' '))
  if(w[0]==='how'&&/^works?$/.test(w[w.length-1]))if(!TRIGGERS.has(w.slice(-3).join(' '))||w[w.length-2]==='work')w.pop()
  for(let i=0;i<w.length;){
   let n=Math.min(4,w.length-i)
   while(n>0&&!TRIGGERS.has(w.slice(i,i+n).join(' ')))n--
   if(n){const x=w.slice(i,i+n);units.push(unit(x,TRIGGERS.get(x.join(' '))));i+=n;continue}
   if(!STOP.has(w[i]))units.push(unit([w[i]]))
   i++
  }
 }
 const list=[]
 for(const u of units){const sig=x=>x.alts.map(a=>a.words.join(' ')).sort().join();if(!list.some(x=>sig(x)===sig(u)))list.push(u)}
 if(!list.length)return {term,units:null,re:null}
 const use=list.slice(0,MAX_UNITS)
 const re=new RegExp('(?<![\\p{L}\\p{N}])(?:'+use.map(u=>'('+[...u.alts].sort((a,b)=>b.words.join(' ').length-a.words.join(' ').length).map(a=>a.words.join('[^\\p{L}\\p{N}]+')).join('|')+')').join('|')+')(?![\\p{L}\\p{N}])','giu')
 return {term,units:use,re}
}
const has=(l,x)=>{let a=0,b=l.length-1;while(a<=b){const c=(a+b)>>1;if(l[c]===x)return true;if(l[c]<x)a=c+1;else b=c-1}return false}
// Word positions of one unit in one transcript; get(hash) returns that word's sorted positions
function positions(u,get,loose){
 const parts=[]
 for(const a of u.alts){
  if(a.loose&&!loose)continue
  const lists=[];for(const h of a.h){const l=get(h);if(!l)break;lists.push(l)}
  if(lists.length<a.h.length)continue
  const l=lists.length===1?lists[0]:lists[0].filter(p=>lists.every((x,k)=>!k||has(x,p+k)))
  if(l.length)parts.push(l)
 }
 return parts.length<2?parts[0]||null:[...new Set(parts.flatMap(l=>[...l]))].sort((a,b)=>a-b)
}
// Tightest stretch that holds every list once, in any order: {at, span, count of separate stretches within NEAR words}
function cluster(lists){
 const i=lists.map(()=>0);let at=-1,span=Infinity,count=0,last=-1
 for(;;){
  let lo=0,hi=-1
  for(let k=0;k<lists.length;k++){const p=lists[k][i[k]];if(p<lists[lo][i[lo]])lo=k;if(p>hi)hi=p}
  const p=lists[lo][i[lo]]
  if(hi-p<span){span=hi-p;at=p}
  if(hi-p<=NEAR&&p>last){count++;last=Math.max(hi,p+NEAR)}
  if(++i[lo]>=lists[lo].length)return {at,span,count}
 }
}
// How well one episode answers the query. tiers: 2 said close together, 3 title/notes + said close together, 4 everything is there but further apart
function judge(pos,title,notes,name,sc){
 const n=pos.length,all=[...Array(n).keys()],said=all.filter(i=>pos[i])
 const near=c=>50*(1-c.span/NEAR)+5*Math.min(c.count,10),bonus=15*all.filter(i=>title[i]).length
 if(sc!=='notes'&&said.length===n){
  const c=cluster(pos)
  if(c.span<=NEAR)return {tier:2,ord:c.at,score:near(c)+bonus}
  if(sc==='spoken')return {tier:4,ord:c.at,score:-Math.log2(c.span)}
 }
 if(sc==='spoken')return null
 const own=i=>title[i]||notes[i],useName=all.some(i=>!name[i]&&(own(i)||(sc!=='notes'&&pos[i])))
 const text=i=>own(i)||(useName&&name[i]),rest=all.filter(i=>!text(i))
 if(sc==='notes')return rest.length?null:{tier:all.every(i=>title[i]||name[i])?3:4,ord:-1,score:bonus}
 if(rest.some(i=>!pos[i]))return null
 const c=said.length?cluster(said.map(i=>pos[i])):null
 if(rest.length){
  const r=cluster(rest.map(i=>pos[i]))
  if(r.span<=NEAR&&(rest.length>1||all.some(own)))return {tier:3,ord:c.span<=NEAR?c.at:r.at,score:near(r)+bonus}
 }else if(all.every(i=>title[i]||(name[i]&&useName)))return {tier:3,ord:c?c.at:-1,score:40+bonus}
 return {tier:4,ord:c?c.at:-1,score:(c?-Math.log2(1+c.span):-20)+bonus}
}
async function postings(m,hashes){
 const mask=(1<<m.terms.bits)-1,by=new Map(),out=new Map(hashes.map(h=>[h,new Map()]))
 for(const h of hashes){const b=h&mask;by.has(b)?by.get(b).add(h>>>m.terms.bits):by.set(b,new Set([h>>>m.terms.bits]))}
 const bs=[...by.keys()],bufs=await grab(m,'terms',bs)
 bs.forEach((b,n)=>{
  const r=new Rd(bufs[n]),want=by.get(b);let hi=0,left=want.size
  while(left&&r.i<r.b.length){
   hi+=r.u();const nd=r.u(),docs=want.has(hi)?out.get(hi*(mask+1)+b):null;let d=0
   for(let i=0;i<nd;i++){d+=r.u();const c=r.u();if(docs){const l=new Int32Array(c);let o=0;for(let j=0;j<c;j++)l[j]=o+=r.u();docs.set(d,l)}else for(let j=0;j<c;j++)while(r.b[r.i++]&128);}
   if(docs)left--
  }
 })
 return out
}
// Titles and notes that contain each word (whole words, 3+ letters)
async function wordFields(m,words){
 const mask=(1<<m.tri.bits)-1
 const at=words.map(w=>{let best=-1;for(let i=0;i+3<=w.length;i++){const b=hashUnits(w.slice(i,i+3))&mask;if(best<0||m.tri.sz[b]<m.tri.sz[best])best=b}return best})
 const bufs=await grab(m,'tri',at),ranges=bufs.map((buf,k)=>{
  const r=new Rd(buf),n=buf.length?r.u():0;let prev=''
  for(let i=0;i<n;i++){const c=r.u(),x=prev.slice(0,c)+r.s(),o=r.u(),l=r.u();if(x===words[k])return [o,l];prev=x}
  return [0,0]
 })
 const posts=await pieces(m.post.f,ranges,false)
 return new Map(words.map((w,k)=>{const r=new Rd(posts[k]),s=new Set();let fd=0;while(r.i<r.b.length){fd+=r.u();s.add(fd)}return [w,s]}))
}
const smartCache=new Map()
function smart(q){
 let p=smartCache.get(q)
 if(!p){
  const pl=planFor(q)
  for(const u of pl.units)for(const a of u.alts)a.h??=a.words.map(hash)
  const hashes=[...new Set(pl.units.flatMap(u=>u.alts.flatMap(a=>a.h)))],words=[...new Set(pl.units.filter(u=>!u.strict).flatMap(u=>u.alts.flatMap(a=>a.words)))].filter(w=>w.length>2)
  p=split().then(ix=>Promise.all([ix.b,ix.s].map(async m=>{
   const [said,fields,strict]=await Promise.all([postings(m,hashes),wordFields(m,words),Promise.all(pl.units.map(u=>u.strict?textMatch(m,u.phrase):null))])
   const text=pl.units.map((u,i)=>[false,true].map(loose=>{
    if(u.strict)return strict[i]||new Set()
    const set=new Set()
    for(const a of u.alts){
     if(a.loose&&!loose)continue
     const s=a.words.filter(w=>w.length>2).map(w=>fields.get(w)).sort((x,y)=>x.size-y.size)
     if(s.length)for(const fd of s[0])if(s.every(x=>x.has(fd)))set.add(fd)
    }
    return set
   }))
   return {m,said,text}
  })))
  p.catch(()=>smartCache.delete(q))
  smartCache.set(q,p)
  if(smartCache.size>4)smartCache.delete(smartCache.keys().next().value)
 }
 return p
}
const unitTest=(u,loose)=>{const re=new RegExp('(?<![\\p{L}\\p{N}])(?:'+u.alts.filter(a=>loose||!a.loose).map(a=>a.words.join('[^\\p{L}\\p{N}]+')).join('|')+')(?![\\p{L}\\p{N}])','iu');return s=>re.test(s)}
// Rows for everything the exact phrase search did not already return
function smartRows(ix,data,pl,sc,pod,exact){
 const rows=[],U=pl.units,tests=[false,true].map(l=>U.map(u=>unitTest(u,l))),anyLoose=U.some(u=>u.alts.some(a=>a.loose))
 const names=new Map(),nameOf=k=>{let x=names.get(k);if(!x)names.set(k,x=tests.map(t=>t.map(f=>f(ix.shows[k]||''))));return x}
 const seen=new Set(exact.map(r=>r.m?(r.m===ix.b?'b':'s')+r.d:r.id))
 const rank=(get,title,notes,name)=>{
  let r=null
  for(const l of anyLoose?[0,1]:[0]){
   const j=judge(sc==='notes'?U.map(()=>null):U.map(u=>positions(u,get,!!l)),title(l),notes(l),name[l],sc)
   if(j&&l){if(!r)r={...j,tier:4,score:j.score-30+(j.tier<4?20:0)}}else if(j)r=j
  }
  return r
 }
 for(const {m,said,text} of data){
  const id=m===ix.b?'b':'s'
  // start from the rarest unit so common words like "bitcoin" are only checked, not walked
  const could=U.map((u,i)=>{const s=new Set([...text[i][1]].map(fd=>fd>>1));if(sc!=='notes')for(const a of u.alts){let x=null;for(const h of a.h){const y=said.get(h);if(!x||y.size<x.size)x=y}for(const d of x.keys())s.add(d)}return s})
  const order=U.map((_,i)=>i).sort((a,b)=>could[a].size-could[b].size),named=m.sk.map(k=>nameOf(k)[1])
  const lead=order.find(i=>!named.some(n=>n[i])),pool=lead===undefined?new Set(could.flatMap(s=>[...s])):could[lead]
  for(const d of [...pool].sort((a,b)=>a-b)){
   if(seen.has(id+d))continue
   if(d>=m.E){
    if(m!==ix.b||(pod&&pod!=='op')||sc==='notes')continue
    const inBody=U.every((_,i)=>text[i][0].has(d*2+1)),l=inBody||U.every((_,i)=>text[i][0].has(d*2)||text[i][0].has(d*2+1))
    if(sc==='spoken'?!inBody:!l)continue
    rows.push({m,d,channel:'op',date:m.date[d],pos:-1,tier:inBody?3:4,score:15*U.filter((_,i)=>text[i][0].has(d*2)).length})
    continue
   }
   const s=m.s[d],k=m.sk[s]
   if(pod&&k!==pod||!order.every(i=>could[i].has(d)||named[s][i]))continue
   const j=rank(h=>said.get(h).get(d),l=>U.map((_,i)=>text[i][l].has(d*2)),l=>U.map((_,i)=>text[i][l].has(d*2+1)),nameOf(k))
   if(j)rows.push({m,d,ord:j.ord,channel:k,date:m.date[d],t:j.ord>=0?0:-1,pos:-1,score:j.score,tier:j.tier})
  }
 }
 if(ix.delta){
  const need=new Set(U.flatMap(u=>u.alts.flatMap(a=>a.h)))
  for(const [id,k,date,title,a,link,txt,start,end] of ix.delta.episodes){
   if(pod&&k!==pod||seen.has(id))continue
   const at=new Map(),marks=[];let o=0
   if(sc!=='notes')for(let i=start;i<end;i++){const x=ix.delta.w[i];if(x<0)marks.push([o,-x-1]);else{if(need.has(x))at.has(x)?at.get(x).push(o):at.set(x,[o]);o++}}
   const j=rank(h=>at.get(h),l=>tests[l].map(f=>f(title)),l=>tests[l].map(f=>f(txt||'')),nameOf(k))
   if(!j)continue
   let t=j.ord>=0?0:-1
   if(t===0)for(const [p,s] of marks){if(p>j.ord)break;t=s}
   rows.push({channel:k,id,date,title,a,link,txt,t,name:ix.shows[k],pos:-1,score:j.score,tier:j.tier,done:true})
  }
 }
 return rows
}
// ---- end smart search ----
async function splitRows(ix,mt,term,tokens,sc,pod){
 const rows=[]
 for(const [m,res] of [[ix.b,mt.b],[ix.s,mt.s]]){
  const ds=new Set([...res.sp.keys(),...[...res.tx].map(fd=>fd>>1).filter(d=>d<m.E)])
  for(const d of [...ds].sort((x,y)=>x-y)){
   if(d>=m.E)continue
   const k=m.sk[m.s[d]]
   if(pod&&k!==pod)continue
   const hit=sc!=='notes'&&res.sp.has(d),heading=res.tx.has(d*2),pos=res.tx.has(d*2+1)?0:-1
   if(!hit&&(sc==='spoken'||(!heading&&pos<0)))continue
   rows.push({m,d,ord:hit?res.sp.get(d):-1,channel:k,date:m.date[d],t:hit?0:-1,pos,score:(hit?200:0)+(heading?100:0)})
  }
  if(m===ix.b&&ix.delta){
   for(const [id,k,date,title,a,link,txt,start,end] of ix.delta.episodes){
    if(pod&&k!==pod)continue
    const t=start<end&&sc!=='notes'?locate(ix.delta.w,start,end,tokens):-1
    const pos=norm(txt).indexOf(term),heading=norm(title).includes(term)
    if(t<0&&(sc==='spoken'||(!heading&&pos<0)))continue
    rows.push({channel:k,id,date,title,a,link,txt,t,name:ix.shows[k],pos,score:(t>=0?200:0)+(heading?100:0),done:true,late:true})
   }
  }
 }
 // podcast rows come in catalog, Spaces, recent order; base rows were pushed before Spaces, so put the delta rows after the Spaces rows
 const late=rows.filter(r=>r.late),early=rows.filter(r=>!r.late&&r.m===ix.b),mid=rows.filter(r=>!r.late&&r.m===ix.s)
 rows.length=0;rows.push(...early,...mid,...late)
 const m=ix.b,res=mt.b
 if((!pod||pod==='op')&&sc!=='notes'){
  const ds=new Set([...res.tx].map(fd=>fd>>1).filter(d=>d>=m.E))
  for(const d of [...ds].sort((x,y)=>x-y)){
   const heading=res.tx.has(d*2),pos=res.tx.has(d*2+1)?0:-1
   if(pos<0&&(sc==='spoken'||!heading))continue
   rows.push({m,d,channel:'op',date:m.date[d],pos,score:(heading?100:0)+(pos>=0?200:0)})
  }
 }
 return rows
}
async function resolveKey(ix,rows,key){
 for(const m of [ix.b,ix.s]){
  const [buf]=await grab(m,'ids',[hashUnits(key)&((1<<m.ids.bits)-1)])
  const hit=buf.length?JSON.parse(new TextDecoder().decode(buf)).find(x=>x[0]===key):null
  if(hit)return rows.find(r=>r.m===m&&r.d===hit[1])
 }
 return rows.find(r=>r.id===key)
}
async function materialize(list,term,shows){
 const todo=list.filter(r=>!r.done&&r.m),jobs=[]
 for(const m of new Set(todo.map(r=>r.m))){
  const mine=todo.filter(r=>r.m===m),timed=mine.filter(r=>r.ord>=0)
  jobs.push(Promise.all([records(m,mine.map(r=>r.d),'text'),records(m,mine.map(r=>r.d),'info'),grab(m,'marks',timed.map(r=>m.mark.get(r.d)))]).then(([txs,inf,marks])=>{
   const times=new Map()
   timed.forEach((r,n)=>{const b=marks[n],rd=new Rd(b);let o=0,t=0,time=0;while(rd.i<b.length){o+=rd.u();t+=rd.z();if(o>r.ord)break;time=t}times.set(r,time)})
   for(const r of mine){
    const [title,txt]=txs.get(r.d),x=inf.get(r.d)
    if(r.d>=m.E){
     const [date,n,a,t,key]=x,body=norm(txt)
     Object.assign(r,{date,n,a,t,key,title,txt,body,id:date+'-'+key,channel:'op',name:'Bitcoin Optech #'+n,pos:body.indexOf(term)})
    }else{
     const [id,k,date,a,link]=x
     Object.assign(r,{channel:k,id,date,title,a,link,txt,t:r.ord>=0?times.get(r):-1,name:shows[k],pos:norm(txt).indexOf(term)})
    }
    r.done=true
   }
  }))
 }
 await Promise.all(jobs)
}
async function browsePod(v,params,pod){
 lazy.disconnect();list.replaceChildren();more.hidden=true
 summaryBox.textContent='Loading…'
 let ix=null
 try{ix=await split()}catch{summaryBox.textContent='Could not load the archive. Reload to retry.';return}
 if(v!==version)return
 const shows=ix.shows
 if(show.length===1)for(const [id,name] of Object.entries(shows).sort((a,b)=>a[1].localeCompare(b[1])))show.add(new Option(name,id))
 show.value=pod
 if(show.selectedIndex<0)show.value=''
 updateChip(show.value,shows)
 scope.value=params.get('scope')||''
 if(scope.selectedIndex<0)scope.value=''
 sorter.value=params.get('sort')||'Newest'
 if(sorter.selectedIndex<0)sorter.value='Newest'
 $('#filters').classList.add('on')
 const rows=[]
 for(const m of [ix.b,ix.s]){
  for(const d of m.marks.docs){
   if(d>=m.E)continue
   const k=m.sk[m.s[d]]
   if(k!==pod)continue
   rows.push({m,d,ord:0,channel:k,date:m.date[d],t:0,pos:-1,score:0})
  }
 }
 if(ix.delta)for(const [id,k,date,title,a,link,txt,start,end] of ix.delta.episodes){
  if(k!==pod||!(start<end))continue
  rows.push({channel:k,id,date,title,a,link,txt,t:0,name:ix.shows[k],pos:-1,score:0,done:true})
 }
 rows.sort((a,b)=>String(b.date).localeCompare(String(a.date)))
 if(sorter.selectedIndex===2)rows.reverse()
 page=0
 let drawing=false
 draw=async()=>{
  if(drawing)return
  drawing=true
  observer.disconnect()
  const slice=rows.slice(page,page+12)
  try{await materialize(slice,'',shows)}catch{drawing=false;if(v===version&&!more.hidden)observer.observe(more);return}
  drawing=false
  if(v!==version)return
  slice.forEach((r,i)=>{const c=cardFor(r,'',null);c.style.setProperty('--i',Math.min(i,9));list.append(c)})
  page+=12
  more.hidden=page>=rows.length
  if(!more.hidden)observer.observe(more)
 }
 try{await materialize(rows.slice(0,12),'',shows)}catch{}
 if(v!==version)return
 const nm=shows[pod]||'this podcast'
 summaryBox.textContent=rows.length.toLocaleString()+' transcribed episode'+(rows.length===1?'':'s')+' from '+nm
 if(!rows.length)list.textContent='No transcribed episodes for this podcast yet.'
 draw()
}
async function render(){
 let v=++version
 const params=new URLSearchParams(location.search),q=(params.get('q')||'').trim().slice(0,100),key=params.get('chapter')
 input.value=q
 const fromHome=glide&&!!q&&!document.body.classList.contains('results')
 glide=false
 const homeForm=fromHome?$('form').getBoundingClientRect():null
 const browsing=!q&&!!params.get('pod')
 $('#list').hidden=!q&&!browsing
 observer.disconnect()
 if(!q)list.replaceChildren()
 document.body.classList.toggle('results',!!q||browsing)
 if(fromHome)glideForm(homeForm)
 scrollTo(0,0)
 if(!q){
  const podOnly=params.get('pod')||''
  if(podOnly)await browsePod(v,params,podOnly)
  else updateChip('')
  return
 }
lazy.disconnect();list.replaceChildren();more.hidden=true
 summaryBox.textContent='Searching…'
 const pl=planFor(q),term=pl.term,tokens=(term.match(/[\p{L}\p{N}]+/gu)||[]).map(hash)
 let ix=null,mt=null,all=null,near=null
 try{const extra=pl.units?smart(q).catch(()=>null):null;ix=await split();mt=await match(term);near=mt&&await extra}catch{mt=null}
 if(v!==version)return
 if(!mt){
  try{all=await(db??=load())}catch{db=null;summaryBox.textContent='Could not load the archive. Submit your search to retry.';return}
  if(v!==version)return
 }
 const shows=all?all.shows:ix.shows
 if(show.length===1)for(const [id,name] of Object.entries(shows).sort((a,b)=>a[1].localeCompare(b[1])))show.add(new Option(name,id))
 show.value=params.get('pod')||''
 scope.value=params.get('scope')||''
 if(scope.selectedIndex<0)scope.value=''
 sorter.value=params.get('sort')||'Newest'
 if(sorter.selectedIndex<0)sorter.value='Newest'
 $('#filters').classList.toggle('on',!!show.value||scope.value!=='')
 updateChip(show.value,shows)
 const sort=sorter.selectedIndex
 rows=all?fullRows(all,term,tokens,scope.value,show.value):await splitRows(ix,mt,term,tokens,scope.value,show.value)
 if(near)rows.push(...smartRows(ix,near,pl,scope.value,show.value,rows))
 if(v!==version)return
 rows.sort((a,b)=>b.date.localeCompare(a.date))
 if(sort===0)rows.sort((a,b)=>b.score-a.score)
 if(sort===2)rows.reverse()
 {const heard=r=>r.channel==='op'?r.pos>=0:r.t>=0;const tier=r=>r.tier??(heard(r)?0:1);rows.sort((a,b)=>tier(a)-tier(b))}// exact phrase first, then the smart tiers
 let sharedRow=null
 if(key){try{sharedRow=all?rows.find(r=>r.id===key):await resolveKey(ix,rows,key)}catch{}}
 const idx=sharedRow?rows.indexOf(sharedRow):-1
 if(idx>0)rows.unshift(...rows.splice(idx,1))
 const totalShows=new Set(rows.map(r=>r.channel||r.name)).size
 page=0
 let drawing=false
 draw=async()=>{
  if(drawing)return
  drawing=true
  observer.disconnect()
  const slice=rows.slice(page,page+12)
  try{await materialize(slice,term,shows)}catch{drawing=false;if(v===version&&!more.hidden)observer.observe(more);return}
  drawing=false
  if(v!==version)return
  slice.forEach((r,i)=>{const c=cardFor(r,q,key===r.id?params.get('t'):null);c.style.setProperty('--i',Math.min(i,9));list.append(c)})
  page+=12
  more.hidden=page>=rows.length
  if(!more.hidden)observer.observe(more)
 }
 try{await materialize(rows.slice(0,12),term,shows)}catch{}
 if(v!==version)return
 summaryBox.textContent=rows.length.toLocaleString()+' result'+(rows.length===1?'':'s')+' from '+totalShows+' podcast'+(totalShows===1?'':'s')
 if(!rows.length){
 list.textContent='No matches. Try a shorter phrase.'
 }
 draw()
}
let draw,current,soundTime,notice
const observer=new IntersectionObserver(items=>{if(items.some(e=>e.isIntersecting)&&!more.hidden)draw()},{rootMargin:'400px'})
const panel=$('#panel'),toggle=$('#filters')
let logTimer,logged
function logSearch(q){
 try{
  q=q.slice(0,100)
  if(q===logged)return
  clearTimeout(logTimer)
  logTimer=setTimeout(()=>{logged=q;try{fetch('/api/log',{method:'POST',body:q,keepalive:true,headers:{'Content-Type':'text/plain'}}).catch(()=>{})}catch{}},800)
 }catch{}
}
// UI animations (MSB-70): search bar glide on the first search from home, staggered results, waveform + progress line while playing
const still=matchMedia('(prefers-reduced-motion: reduce)')
let glide=false
function glideForm(a){
 const f=$('form'),b=f.getBoundingClientRect()
 if(still.matches||!f.animate)return
 const dx=a.left-b.left,dy=a.top-b.top
 if(Math.abs(dx)<1&&Math.abs(dy)<1)return
 f.getAnimations().forEach(x=>x.cancel())
 f.animate([{transformOrigin:'0 0',transform:`translate(${dx}px,${dy}px)`},{transformOrigin:'0 0',transform:'none'}],{duration:420,easing:'cubic-bezier(.2,.8,.2,1)'})
}
function update(q){
 q=q.trim()
 if(!q){
  if(show.value){
   const p=new URLSearchParams({pod:show.value})
   if(sorter.value!=='Newest')p.set('sort',sorter.value)
   history.pushState(null,'','?'+p)
   input.blur()
   render()
   return
  }
  if(new URLSearchParams(location.search).get('pod')){history.pushState(null,'','/')}
  return input.focus()
 }
 glide=true
 logSearch(q)
 const p=new URLSearchParams({q})
 if(scope.value!=='')p.set('scope',scope.value)
 if(show.value)p.set('pod',show.value)
 if(sorter.value!=='Newest')p.set('sort',sorter.value)
 history.pushState(null,'','?'+p)
 input.blur()
 render()
}
$('#podchip')&&($('#podchip button').onclick=()=>{
 show.value=''
 const q=input.value.trim()
 if(!q){history.pushState(null,'','/');scope.value='';render();return}
 update(q)
})
function openPanel(open){panel.hidden=!open;toggle.setAttribute('aria-expanded',open)}
toggle.onclick=()=>openPanel(panel.hidden)
$('#reset').onclick=()=>{show.value='';scope.value='';sorter.value='Newest';update(input.value)}
show.onchange=scope.onchange=sorter.onchange=()=>update(input.value)
$('form').onsubmit=e=>{e.preventDefault();openPanel(false);update(input.value)}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{input.value=b.textContent;update(b.textContent)})
$('#home').onclick=e=>{if(e.metaKey||e.ctrlKey)return;e.preventDefault();history.pushState(null,'','/');openPanel(false);show.value='';scope.value='';sorter.value='Newest';render()}
window.onpopstate=render
const icon='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V3m-4 4 4-4 4 4M5 11v9h14v-9"/></svg>'
async function share(r,t){
 const p=new URLSearchParams({q:r.q,chapter:r.id,t:Math.floor(t)})
 if(r.notes)p.set('scope','')
 const host=location.hostname,url=(/(^|\.)bitcoinpodsearch\.com$/.test(host)||host==='localhost'?location.origin:'https://www.bitcoinpodsearch.com')+'/?'+p
 try{await navigator.clipboard.writeText(url);clearTimeout(notice);$('#toast').textContent='Link copied';notice=setTimeout(()=>$('#toast').textContent='',1800)}
 catch{prompt('Copy link',url)}
}
let currentBtn=null
function playIcons(){
 const on=!player.paused&&!player.ended
 document.querySelectorAll('.actions .play').forEach(s=>{
  const b=s.parentNode,active=b===currentBtn&&on
  if(active){if(!s.firstElementChild)s.innerHTML='<u></u><u></u><u></u><u></u>';s.classList.add('eq')}
  else{s.classList.remove('eq');if(s.firstElementChild||s.textContent!=='▶')s.textContent='▶'}
  const art=b.closest('article');if(art)art.classList.toggle('playing',active)
  b.setAttribute('aria-label',active?'Pause':'Play')
 })
}
player.addEventListener('play',playIcons)
player.addEventListener('playing',playIcons)
player.addEventListener('pause',playIcons)
player.addEventListener('ended',playIcons)
function progress(){
 const art=currentBtn&&currentBtn.isConnected?currentBtn.closest('article'):null
 document.querySelectorAll('article.playing').forEach(a=>{if(a!==art||player.paused||player.ended)a.classList.remove('playing')})
 if(!art)return
 const d=player.duration
 const p=isFinite(d)&&d>0?Math.min(1,Math.max(0,player.currentTime/d)):0
 art.style.setProperty('--p',(p*100).toFixed(2)+'%')
}
player.addEventListener('timeupdate',progress)
player.addEventListener('seeked',progress)
player.addEventListener('durationchange',progress)
$('#close').onclick=()=>{player.pause();bar.hidden=true;current=null;currentBtn=null;playIcons()}
$('#moment').innerHTML=icon
$('#moment').onclick=()=>share(current,player.readyState?player.currentTime:soundTime)
function play(r,t){
 current=r;soundTime=t;bar.hidden=false
 $('aside strong').textContent=r.title
 $('aside small').textContent=r.name
 player.src=r.a.split('#')[0]+'#t='+t
 player.onloadedmetadata=()=>{player.currentTime=t}
 player.onerror=()=>{const link=document.createElement('a');link.href=player.src;link.textContent='Open original audio';link.target='_blank';$('aside small').replaceChildren(link)}
 player.play().catch(()=>{})
}
function highlight(s,q,short=false){
 const pl=planFor(q);q=pl.term
 const words=q.match(/[\p{L}\p{N}]+/gu)||[]
 let i=norm(s).indexOf(norm(q)),len=q.length
 if(i<0&&words.length){
 const m=s.match(new RegExp(words.join('[^\\p{L}\\p{N}]+'),'iu'))
 if(m){i=m.index;len=m[0].length}
 }
 if(i<0&&pl.re)return highlightWords(s,pl.re,short)
 if(i<0)return safe(short?s.slice(0,250):s)
 const from=short&&i>36?s.lastIndexOf(' ',i-36)+1:0
 return (from?'…':'')+safe(s.slice(from,i))+'<mark>'+safe(s.slice(i,i+len))+'</mark>'+safe(s.slice(i+len,short?i+len+220:undefined))
}
// Marks every matched word; the short version starts where the most different search words sit together
function highlightWords(s,re,short){
 const hits=[...s.matchAll(re)].map(m=>({i:m.index,e:m.index+m[0].length,u:m.slice(1).findIndex(x=>x!==undefined)}))
 if(!hits.length)return safe(short?s.slice(0,250):s)
 let from=0,end=s.length
 if(short){
  let best=0,top=0
  hits.forEach((h,k)=>{const n=new Set(hits.slice(k,k+40).filter(x=>x.e<=h.i+200).map(x=>x.u)).size;if(n>top){top=n;best=k}})
  const i=hits[best].i
  from=i>36?s.lastIndexOf(' ',i-36)+1:0;end=Math.min(s.length,Math.max(hits[best].e,i)+220)
 }
 let out=from?'…':'',at=from
 for(const h of hits)if(h.i>=from&&h.e<=end){out+=safe(s.slice(at,h.i))+'<mark>'+safe(s.slice(h.i,h.e))+'</mark>';at=h.e}
 return out+safe(s.slice(at,end))
}
// Card links (always visible, also on collapsed cards) + podcast filter chip
let txCaps=null
const capsReady=()=>txCaps??=Promise.all([fetch('/captions.json').then(r=>r.ok?r.json():{}).catch(()=>({})),recentJson().then(j=>j.captions||{}).catch(()=>({}))]).then(([a,b])=>({...a,...b}))
function hasTx(r){
 if(r.channel==='op')return false
 if(r.m&&r.d<r.m.E)return r.m.mark.has(r.d)
 if(r.tx!==undefined)return r.tx
 return r.t>=0
}
function txLink(id){const a=document.createElement('a');a.className='txlink';a.href='/transcript/?ep='+encodeURIComponent(id);a.textContent='Transcript';return a}
let chipShows=null
function updateChip(pod,shows){
 const chip=$('#podchip');if(!chip)return
 if(shows)chipShows={...(chipShows||{}),...shows}
 if(!pod){chip.hidden=true;return}
 chip.querySelector('span').textContent=(chipShows&&chipShows[pod])||'This podcast'
 chip.hidden=false
}
const lazy=new IntersectionObserver(entries=>entries.forEach(e=>{
 if(e.isIntersecting){lazy.unobserve(e.target);e.target.readExcerpt()}
}),{rootMargin:'150px'})
function cardFor(r,q,shared){
 const {date,title,txt,channel}=r,op=channel==='op',space=String(r.id).startsWith('x-'),d=date.slice(0,4)+'/'+date.slice(4,6)+'/'+date.slice(6)
 const url=r.link||'https://bitcoinops.org/en/podcast/'+d+'/#'+encodeURIComponent(r.key)+'-transcript'
 const t=shared!==null&&/^\d{1,6}$/.test(shared)?Number(shared):Math.max(0,r.t)
 r.q=q;r.notes=r.t<0||op&&r.pos<0
 const card=document.createElement('article')
 const dateText=new Date(d.replaceAll('/','-')+'T12:00:00').toLocaleDateString('en-US',{dateStyle:'medium'})
 card.innerHTML='<details><summary><span class="meta"><span class="cover"><img loading="lazy" alt="" src="/covers/'+channel+'.jpg"></span><b>'+safe(r.name)+'</b><time>'+dateText+'</time>'+(space?'<a class="kind" href="'+safe(r.link)+'" target="_blank" rel="noopener" onclick="event.stopPropagation()">𝕏 Space</a>':'')+'</span><h2>'+highlight(title,q)+'</h2><p></p></summary><div class="expanded"><p></p>'+(op?'<small> · Adapted under <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC BY-SA 2.0</a></small>':'')+'</div></details><div class="actions"><div class="lead"><button><span class="play">▶</span>'+(r.t>=0||shared!==null?clock(t):'')+'</button><span class="links"><a class="orig" target="_blank" rel="noopener"></a></span></div><button class="share" aria-label="Copy link to this result">'+icon+'</button></div>'
 const [playBtn,shareBtn]=card.querySelectorAll('button')
 playBtn.setAttribute('aria-label','Play')
 playBtn.onclick=()=>{
  if(currentBtn===playBtn&&player.src&&!player.ended){player.paused?player.play().catch(()=>{}):player.pause();return}
  currentBtn=playBtn;playIcons();play(r,t);progress()
 }
 shareBtn.onclick=()=>share(r,t)
 const a=card.querySelector('.links a.orig');a.href=url;a.textContent=op?'Full transcript':space?'Original Space':'Original episode'
 const [short,full]=card.querySelectorAll('p')
 function body(text,label){
 const tag=label?'<small>'+label+' · </small>':''
 short.innerHTML=tag+highlight(text,q,true)
 full.innerHTML=tag+highlight(text,q)
 }
 body(txt,op?'':'Show notes')
 const links=card.querySelector('.links')
 if(!op&&hasTx(r))links.append(' · ',txLink(r.id))
 else if(!op&&r.m===undefined&&r.tx===undefined&&!String(r.id).startsWith('x-'))capsReady().then(c=>{if(Object.hasOwn(c,r.id)&&!links.querySelector('.txlink'))links.append(' · ',txLink(r.id))})
 if(!op&&r.t>=0){
 short.textContent='Loading transcript…'
 card.readExcerpt=async()=>{
 try{
 const res=await fetch('/api/excerpt?id='+encodeURIComponent(r.id)+'&t='+r.t,{signal:AbortSignal.timeout(10000)})
 if(!res.ok)throw Error()
 const data=await res.json()
 if(!highlight(data.text,q).includes('<mark>'))throw Error()
 body(data.text,'')
 if(!links.querySelector('.txlink'))links.append(' · ',txLink(r.id))
 }catch{body(txt,'Transcript match · Show notes')}
 }
 lazy.observe(card)
 }
 return card
}
async function countEpisodes(){
 try{
  const [b,s,j]=await Promise.all(['b','s'].map(p=>fetch('/ix/'+p+'-count.json').then(r=>{if(!r.ok)throw Error(p);return r.json()})).concat(recentJson().catch(()=>null)))
  const known=new Set([...b.shows,...s.shows]),dl=j?j.episodes.filter(e=>known.has(e[1])):[]
  const n=b.E+s.E+dl.length,sp=new Set(s.shows),nx=s.E+dl.filter(e=>sp.has(e[1])).length
  const pods=new Set([...b.shows,...dl.map(e=>e[1])].filter(x=>!sp.has(x))).size
  $('#count').innerHTML=n.toLocaleString('en-US')+' episodes · <a href="/podcasts" style="text-decoration:underline;text-decoration-color:#d6d0c9;text-underline-offset:3px">'+pods.toLocaleString('en-US')+' podcasts</a> · '+nx.toLocaleString('en-US')+' X Spaces · updated daily'
 }catch{}
}
countEpisodes()
let typing
input.addEventListener('focus',()=>{split().catch(()=>{})},{once:true})
input.addEventListener('input',()=>{clearTimeout(typing);typing=setTimeout(()=>{const t=planFor(input.value.trim().slice(0,100)).term;if(t.length>=3)match(t).catch(()=>{})},250)})
render()

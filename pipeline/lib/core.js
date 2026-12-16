// Shared by the daily update function and local tooling (CommonJS, no dependencies)
const zlib=require('zlib')
const UA='Mozilla/5.0 (compatible; BitcoinPodSearch/1.0; +https://www.bitcoinpodsearch.com)'
const norm=s=>s.toLowerCase().replace(/[‐‑–—-]/g,' ')
function hash(w){let h=2166136261;for(const c of w)h=Math.imul(h^c.codePointAt(0),16777619);return h&2147483647}
const tokensOf=text=>(norm(text).match(/[\p{L}\p{N}]+/gu)||[]).map(hash)
async function get(url,ms=8000,binary=false){
 const res=await fetch(url,{headers:{'user-agent':UA,accept:'*/*'},signal:AbortSignal.timeout(ms),redirect:'follow'})
 if(!res.ok)throw Error('HTTP '+res.status+' '+url)
 return binary?Buffer.from(await res.arrayBuffer()):res.text()
}
async function readTranscript(url,ms=8000){
 const res=await fetch(url,{headers:{'user-agent':UA},signal:AbortSignal.timeout(ms)})
 if(!res.ok)throw Error('HTTP '+res.status)
 if(url.split('?')[0].endsWith('.json'))return (await res.json()).segments.map(s=>[Math.floor(s.start),s.text])
 const rows=[]
 for(const block of (await res.text()).replaceAll('\r','').split(/\n\s*\n/)){
  const m=block.match(/(?:(\d+):)?(\d\d):(\d\d)[,.]\d+\s+-->[^\n]*\n([\s\S]+)/)
  if(m)rows.push([3600*(+m[1]||0)+60*m[2]+Number(m[3]),m[4].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()])
 }
 return rows
}
function wordsFromRows(rows){const out=[];for(const [t,text] of rows){out.push(-t-1);for(const h of tokensOf(text))out.push(h)}return out}
const ent={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}
const decode=s=>s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{if(e[0]==='#')try{return String.fromCodePoint(e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):+e.slice(1))}catch{return m};return ent[e.toLowerCase()]??m})
const strip=s=>decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()
const tag=(x,n)=>{const m=x.match(new RegExp('<'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+n+'>','i'));return m?m[1]:''}
const attr=(x,n)=>{const m=x.match(new RegExp(n+'="([^"]*)"','i'));return m?decode(m[1]):''}
function ymd(s){const d=new Date(strip(s));if(isNaN(d))return '';return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,'0')+String(d.getUTCDate()).padStart(2,'0')}
function parseFeed(xml){
 const items=[],head=xml.split(/<item[\s>]/i)[0]
 for(const raw of xml.split(/<item[\s>]/i).slice(1)){
  const x=raw.split(/<\/item>/i)[0]
  const enc=x.match(/<enclosure\b[^>]*>/i),title=strip(tag(x,'title')),date=ymd(tag(x,'pubDate'))
  if(!enc||!title||!date)continue
  const tr=[...x.matchAll(/<podcast:transcript\b[^>]*>/gi)].map(m=>({url:attr(m[0],'url'),type:attr(m[0],'type')})).filter(t=>t.url)
  items.push({guid:strip(tag(x,'guid')),title,date,audio:attr(enc[0],'url'),link:strip(tag(x,'link')),desc:strip(tag(x,'content:encoded')||tag(x,'description')||tag(x,'itunes:summary')),tr})
 }
 return {link:strip(tag(head.replace(/<item[\s\S]*$/i,''),'link')),items}
}
const pickTranscript=tr=>{const ok=tr.filter(t=>/\.(srt|vtt|json)(\?|$)/i.test(t.url)||/srt|vtt|json/i.test(t.type));return (ok.find(t=>/srt|vtt/i.test(t.type+t.url))||ok[0]||{}).url}
const audioKey=u=>(u||'').split('?')[0]
const gunzip=b=>JSON.parse(zlib.gunzipSync(b).toString())
module.exports={UA,norm,hash,tokensOf,get,readTranscript,wordsFromRows,parseFeed,pickTranscript,audioKey,strip,gunzip}

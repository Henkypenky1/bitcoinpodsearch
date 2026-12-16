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
async function recent(){
 try{
  const [a,b]=await Promise.all([fetch('/api/delta?f=json'),fetch('/api/delta?f=terms')])
  if(!a.ok||!b.ok)return null
  return {j:await a.json(),w:new Int32Array(await new Response(b.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())}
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
 show.length=1
 for(const [id,name] of Object.entries(shows).sort((a,b)=>a[1].localeCompare(b[1])))show.add(new Option(name,id))
 const chapters=data.flatMap(([date,n,a,cs])=>cs.map(([t,key,title,txt])=>({date,n,a,t,key,title,txt,body:norm(txt),id:date+'-'+key,channel:'op',name:'Bitcoin Optech #'+n})))
 return {episodes,shows,chapters,words}
}
async function render(){
 let v=++version
 const params=new URLSearchParams(location.search),q=(params.get('q')||'').trim().slice(0,100),key=params.get('chapter')
 input.value=q
 $('#list').hidden=!q
 observer.disconnect()
 if(!q)list.replaceChildren()
 document.body.classList.toggle('results',!!q)
 scrollTo(0,0)
 if(!q)return
lazy.disconnect();list.replaceChildren();more.hidden=true
 summaryBox.textContent='Searching…'
 let all
 try{all=await(db??=load())}catch{db=null;summaryBox.textContent='Could not load the archive. Submit your search to retry.';return}
 if(v!==version)return
 show.value=params.get('pod')||''
 scope.value=params.get('scope')||''
 if(scope.selectedIndex<0)scope.value=''
 sorter.value=params.get('sort')||'Newest'
 if(sorter.selectedIndex<0)sorter.value='Newest'
 $('#filters').classList.toggle('on',!!show.value||scope.value!=='')
 const term=norm(q),sort=sorter.selectedIndex,tokens=(term.match(/[\p{L}\p{N}]+/gu)||[]).map(hash)
 rows=[]
 for(const [id,k,date,title,a,link,txt,start,end] of all.episodes){
  if(show.value&&k!==show.value)continue
  const name=all.shows[k],t=start<end&&scope.value!=='notes'?locate(all.words,start,end,tokens):-1
  const pos=norm(txt).indexOf(term),heading=norm(title).includes(term)
  if(t<0&&(scope.value==='spoken'||(!heading&&pos<0)))continue
  rows.push({channel:k,id,date,title,a,link,txt,t,name,pos,score:(t>=0?200:0)+(heading?100:0)})
 }
 if((!show.value||show.value==='op')&&scope.value!=='notes')for(const r of all.chapters){
 const pos=r.body.indexOf(term),heading=norm(r.title).includes(term)
 if(pos<0&&(scope.value==='spoken'||!heading))continue
 rows.push({...r,pos,score:(heading?100:0)+(pos>=0?200:0)})
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date))
 if(sort===0)rows.sort((a,b)=>b.score-a.score)
 if(sort===2)rows.reverse()
 {const heard=r=>r.channel==='op'?r.pos>=0:r.t>=0;rows=[...rows.filter(heard),...rows.filter(r=>!heard(r))]}
 const idx=rows.findIndex(r=>r.id===key)
 if(idx>0)rows.unshift(...rows.splice(idx,1))
 const totalShows=new Set(rows.map(r=>r.channel||r.name)).size
 summaryBox.textContent=rows.length.toLocaleString()+' result'+(rows.length===1?'':'s')+' from '+totalShows+' podcast'+(totalShows===1?'':'s')
 if(!rows.length){
 list.textContent='No matches. Try a shorter phrase.'
 }
 page=0
 draw=()=>{
  observer.disconnect()
  for(const r of rows.slice(page,page+12))list.append(cardFor(r,q,key===r.id?params.get('t'):null))
  page+=12
  more.hidden=page>=rows.length
  if(!more.hidden)observer.observe(more)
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
function update(q){
 q=q.trim()
 if(!q)return input.focus()
 logSearch(q)
 const p=new URLSearchParams({q})
 if(scope.value!=='')p.set('scope',scope.value)
 if(show.value)p.set('pod',show.value)
 if(sorter.value!=='Newest')p.set('sort',sorter.value)
 history.pushState(null,'','?'+p)
 input.blur()
 render()
}
function openPanel(open){panel.hidden=!open;toggle.setAttribute('aria-expanded',open)}
toggle.onclick=()=>openPanel(panel.hidden)
$('#reset').onclick=()=>{show.value='';scope.value='';sorter.value='Newest';update(input.value)}
show.onchange=scope.onchange=sorter.onchange=()=>update(input.value)
$('form').onsubmit=e=>{e.preventDefault();openPanel(false);update(input.value)}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>update(b.textContent))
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
  s.textContent=active?'⏸\uFE0E':'▶'
  b.setAttribute('aria-label',active?'Pause':'Play')
 })
}
player.addEventListener('play',playIcons)
player.addEventListener('playing',playIcons)
player.addEventListener('pause',playIcons)
player.addEventListener('ended',playIcons)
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
 const words=q.match(/[\p{L}\p{N}]+/gu)||[]
 let i=norm(s).indexOf(norm(q)),len=q.length
 if(i<0&&words.length){
 const m=s.match(new RegExp(words.join('[^\\p{L}\\p{N}]+'),'iu'))
 if(m){i=m.index;len=m[0].length}
 }
 if(i<0)return safe(short?s.slice(0,250):s)
 const from=short&&i>36?s.lastIndexOf(' ',i-36)+1:0
 return (from?'…':'')+safe(s.slice(from,i))+'<mark>'+safe(s.slice(i,i+len))+'</mark>'+safe(s.slice(i+len,short?i+len+220:undefined))
}
const lazy=new IntersectionObserver(entries=>entries.forEach(e=>{
 if(e.isIntersecting){lazy.unobserve(e.target);e.target.readExcerpt()}
}),{rootMargin:'150px'})
function cardFor(r,q,shared){
 const {date,title,txt,channel}=r,op=channel==='op',space=/^https:\/\/x\.com\/i\/spaces\//.test(r.a||''),d=date.slice(0,4)+'/'+date.slice(4,6)+'/'+date.slice(6)
 const url=r.link||'https://bitcoinops.org/en/podcast/'+d+'/#'+encodeURIComponent(r.key)+'-transcript'
 const t=shared!==null&&/^\d{1,6}$/.test(shared)?Number(shared):Math.max(0,r.t)
 r.q=q;r.notes=r.t<0||op&&r.pos<0
 const card=document.createElement('article')
 const dateText=new Date(d.replaceAll('/','-')+'T12:00:00').toLocaleDateString('en-US',{dateStyle:'medium'})
 card.innerHTML='<details><summary><span class="meta"><span class="cover"><img loading="lazy" alt="" src="/covers/'+channel+'.jpg"></span><b>'+safe(r.name)+'</b><time>'+dateText+'</time></span><h2>'+highlight(title,q)+'</h2><p></p></summary><div class="expanded"><p></p><a target="_blank" rel="noopener"></a> '+(op?'<small> · Adapted under <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC BY-SA 2.0</a></small>':'')+'</div></details><div class="actions"><button><span class="play">▶</span>'+(r.t>=0||shared!==null?clock(t):'')+'</button><button class="share" aria-label="Copy link to this result">'+icon+'</button></div>'
 const [playBtn,shareBtn]=card.querySelectorAll('button')
 playBtn.setAttribute('aria-label','Play')
 playBtn.onclick=()=>{
  if(space){window.open(r.link,'_blank','noopener');return}
  if(currentBtn===playBtn&&player.src&&!player.ended){player.paused?player.play().catch(()=>{}):player.pause();return}
  currentBtn=playBtn;playIcons();play(r,t)
 }
 shareBtn.onclick=()=>share(r,t)
 const a=card.querySelector('a');a.href=url;a.textContent=op?'Full transcript':space?'Original Space':'Original episode'
 const [short,full]=card.querySelectorAll('p')
 function body(text,label){
 const tag=label?'<small>'+label+' · </small>':''
 short.innerHTML=tag+highlight(text,q,true)
 full.innerHTML=tag+highlight(text,q)
 }
 body(txt,op?'':'Show notes')
 if(!op&&r.t>=0){
 short.textContent='Loading transcript…'
 card.readExcerpt=async()=>{
 try{
 const res=await fetch('/api/excerpt?id='+encodeURIComponent(r.id)+'&t='+r.t,{signal:AbortSignal.timeout(10000)})
 if(!res.ok)throw Error()
 const data=await res.json()
 if(!highlight(data.text,q).includes('<mark>'))throw Error()
 body(data.text,'')
 const link=document.createElement('a');link.href=data.url;link.target='_blank';link.rel='noopener';link.textContent='Transcript'
 a.after(' · ',link)
 }catch{body(txt,'Transcript match · Show notes')}
 }
 lazy.observe(card)
 }
 return card
}
render()

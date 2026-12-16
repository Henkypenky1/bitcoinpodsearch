// local test: node run-local.js <stateDir> [hideDays]
const fs=require('fs'),C=require('./lib/core'),U=require('./lib/update')
const dir=process.argv[2]||'state',hide=+process.argv[3]||0
fs.mkdirSync(dir,{recursive:true})
const [shows,eps]=C.gunzip(fs.readFileSync('/tmp/site/catalog.bin'))
let baseEps=eps
if(hide){const cut=new Date(Date.now()-hide*864e5),c=cut.getUTCFullYear()+String(cut.getUTCMonth()+1).padStart(2,'0')+String(cut.getUTCDate()).padStart(2,'0');baseEps=eps.filter(e=>e[2]<c)}
const feeds=JSON.parse(fs.readFileSync('feeds-found.json'))
const sf=dir+'/delta.json',st=fs.existsSync(sf)?JSON.parse(fs.readFileSync(sf)):{episodes:[],captions:{},pending:{}}
st.words=fs.existsSync(dir+'/terms.bin')?U.unpackWords(fs.readFileSync(dir+'/terms.bin')):[]
U.update({base:{shows,episodes:baseEps},feeds,state:st,log:(...a)=>console.log(...a)}).then(s=>{
 fs.writeFileSync(sf,JSON.stringify({v:1,updated:new Date().toISOString(),episodes:st.episodes,captions:st.captions,pending:st.pending}))
 fs.writeFileSync(dir+'/terms.bin',U.packWords(st.words))
 console.log(JSON.stringify({...s,added:s.added.length}),'episodes in delta',st.episodes.length,'words',st.words.length)
 console.log(st.episodes.slice(0,5).map(e=>[e[0],e[2],e[3].slice(0,50),e[7],e[8]]))
})

// Offline tests for the smart search in app.js. Run: node --test tests/smart-search.test.js
const fs=require('fs'),path=require('path'),vm=require('vm'),test=require('node:test'),assert=require('node:assert/strict')
const src=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8')
const cut=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i,a);return src.slice(i,j)}
const code=[src.split('\n').filter(l=>/^const (safe|norm)=/.test(l)).join('\n'),cut('function hash(w){','function locate('),cut('// ---- Smart search','// ---- end smart search'),cut('function highlight(','// Card links')].join('\n')
const A=vm.runInNewContext(code+'\n;({norm,hash,planFor,cluster,judge,positions,smartRows,highlight,STOP})',{})
const plain=x=>JSON.parse(JSON.stringify(x))
const keys=q=>{const p=A.planFor(q);return p.units&&plain(p.units.map(u=>u.key))}
const alts=(q,i=0)=>plain(A.planFor(q).units[i].alts.map(a=>(a.loose?'~':'')+a.words.join(' ')))

// A tiny archive: every episode goes through the "recent episodes" path, with one time mark every 5 words (10 s)
function search(eps,q,{scope='',pod=''}={}){
 const words=[],episodes=eps.map(([id,show,title,notes,said])=>{
  const start=words.length
  A.norm(said).split(/\s+/).filter(Boolean).forEach((w,i)=>{if(i%5===0)words.push(-(i*2)-1);words.push(A.hash(w))})
  return [id,String(show),'20260101',title,'a.mp3','',notes,start,words.length]
 })
 const pl=A.planFor(q)
 for(const u of pl.units)for(const a of u.alts)a.h=a.words.map(A.hash)
 return plain(A.smartRows({b:{},delta:{w:Int32Array.from(words),episodes},shows:{1:'The Bitcoin Show',2:'Mining Weekly'}},[],pl,scope,pod,[]))
}
const filler=n=>Array(n).fill('blah').join(' ')

test('plain phrase keeps its exact term and gets units',()=>{assert.equal(A.planFor('quantum computing').term,'quantum computing');assert.deepEqual(keys('quantum computing'),['quantum','computing'])})
test('single words are left alone',()=>{assert.equal(keys('btc'),null);assert.equal(keys('mining'),null)})
test('one quoted phrase is strict',()=>{const p=A.planFor('"proof of work"');assert.equal(p.term,'proof of work');assert.equal(p.units,null);assert.equal(A.planFor('“what is money”').term,'what is money')})
test('quoted phrase plus words keeps stop words inside the quotes',()=>{const p=A.planFor('Saylor on "store of value"');assert.deepEqual(plain(p.units.map(u=>[u.key,u.strict])),[['"store of value"',true],['saylor',false]])})
test('questions lose filler words',()=>{
 assert.deepEqual(keys('what does Saylor say about quantum computing?'),['saylor','quantum','computing'])
 assert.deepEqual(keys("what's Lyn Alden's opinion on inflation"),['lyn','alden','inflation'])
 assert.deepEqual(keys('how does the lightning network work?'),['lightning network'])
 assert.deepEqual(keys('how does proof of work work'),['proof of work'])
 assert.deepEqual(keys('how is proof of work'),['proof of work'])
 assert.equal(A.planFor('is quantum computing a threat?').term,'is quantum computing a threat')
})
test('all filler falls back to the original words',()=>assert.equal(keys('what is this about'),null))
test('word forms and synonyms',()=>{
 assert(alts('ln channels').includes('lightning'));assert(alts('ln channels',1).includes('channel'))
 assert(alts('btc etfs').includes('bitcoin'));assert(alts('btc etfs',1).includes('etf'))
 assert(alts('miners capitulation').includes('mining'))
 assert(alts('self-custody tips').includes('self custody'));assert(alts('multi-sig setup').includes('multisig'))
 assert(alts('mstr debt').includes('~strategy'))
 assert(alts('dca plan').includes('dollar cost averaging'))
 for(const q of ['hardware wallet backup','cbdc risk','btc etfs'])for(const u of A.planFor(q).units)assert(u.alts.length<=10)
 assert(!alts('trading strategy',1).includes('microstrategy'))
})
test('cluster finds the tightest stretch in any order',()=>assert.deepEqual(plain(A.cluster([[5,500],[200,510],[90,505]])),{at:500,span:10,count:1}))
test('any word order, jumps to the closest mention',()=>{
 const said='debt '+filler(200)+' treasury '+filler(200)+' debt for the bitcoin treasury '+filler(50)
 const [r]=search([['a',1,'Episode','',said]],'bitcoin treasury debt')
 assert.equal(r.tier,2);assert.equal(r.t,800)// that "debt" is word 402; its cue starts at word 400 = 800 s
})
test('title + spoken',()=>{
 const [r]=search([['a',1,'Michael Saylor returns','',filler(100)+' quantum computers are here']],'what does Saylor say about quantum computing?')
 assert.equal(r.tier,3);assert.equal(r.t,200)
})
test('ranking: close together > title + spoken > far apart',()=>{
 const eps=[['far',1,'x','','saylor '+filler(300)+' quantum '+filler(300)+' computing'],['cross',1,'Saylor','','quantum computing'],['near',1,'x','','saylor on quantum computing'],['none',1,'x','','quantum only']]
 const r=search(eps,'saylor quantum computing')
 assert.deepEqual(r.sort((a,b)=>a.tier-b.tier).map(x=>[x.id,x.tier]),[['near',2],['cross',3],['far',4]])
})
test('looser synonyms rank last',()=>{
 const r=search([['a',1,'x','','cold storage backup'],['b',1,'x','','hardware wallet backup']],'hardware wallet backup')
 assert.deepEqual(r.map(x=>[x.id,x.tier]),[['a',4],['b',2]])
})
test('podcast filter and scope',()=>{
 const eps=[['said',1,'x','','miners capitulated'],['notes',2,'Miner capitulation','',''],['mixed',1,'Capitulation','','the miners']]
 const ids=o=>search(eps,'miners capitulation',o).map(r=>r.id)
 assert.deepEqual(ids(),['said','notes','mixed']);assert.deepEqual(ids({pod:'2'}),['notes'])
 assert.deepEqual(ids({scope:'spoken'}),['said']);assert.deepEqual(ids({scope:'notes'}),['notes'])
 assert.equal(search(eps,'miners capitulation',{scope:'notes'})[0].t,-1)
})
test('show name alone is not a match',()=>assert.deepEqual(search([['a',2,'x','','nothing here']],'the mining weekly'),[]))
test('quoted unit stays exact inside a longer query',()=>{
 const r=search([['a',1,'x','','saylor calls it a store of value'],['b',1,'x','','saylor will value the store']],'saylor "store of value"')
 assert.deepEqual(r.map(x=>x.id),['a'])
})
test('highlighting',()=>{
 assert.equal(A.highlight('On Quantum Computing now','quantum computing'),'On <mark>Quantum Computing</mark> now')
 assert.equal(A.highlight('Saylor said a quantum computer is far','what does Saylor say about quantum computing?'),'<mark>Saylor</mark> said a <mark>quantum</mark> <mark>computer</mark> is far')
 assert.equal(A.highlight('The Lightning Network & channel <b>','ln channels'),'The <mark>Lightning</mark> Network &amp; <mark>channel</mark> &lt;b&gt;')
 assert.equal(A.highlight('work of proof','"proof of work"'),'work of proof')
 const far=filler(300)+' saylor '+filler(60)+' saylor sees quantum risk '+filler(100)
 assert.match(A.highlight(far,'saylor quantum',true),/<mark>saylor<\/mark> sees <mark>quantum<\/mark>/)
})

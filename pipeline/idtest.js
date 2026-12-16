const C=require('./lib/core'),fs=require('fs'),crypto=require('crypto')
const [shows,eps]=C.gunzip(fs.readFileSync('/tmp/site/catalog.bin')),feeds=JSON.parse(fs.readFileSync('feeds-found.json'))
;(async()=>{
 for(const k of ['9','22','1','161']){
  const f=feeds[k]; if(!f){console.log(k,'nofeed');continue}
  const p=C.parseFeed(await C.get(f.feed,15000))
  const it=p.items[0], base=eps.find(e=>e[1]===k&&(e[3]===it.title||C.audioKey(e[4])===C.audioKey(it.audio)))
  if(!base){console.log(k,'no base match',it.title);continue}
  const want=base[0].split('-')[1], cand={}
  for(const [n,v] of Object.entries({guid:it.guid,audio:it.audio,audioKey:C.audioKey(it.audio),title:it.title,link:it.link,kguid:k+it.guid,kaudio:k+it.audio,ktitle:k+it.title,ktitledate:k+it.title+it.date,titledate:it.title+it.date})) for(const a of ['sha1','md5','sha256']){const h=crypto.createHash(a).update(v).digest('hex');if(h.startsWith(want)||h.slice(-12)===want)cand[n+':'+a]=1}
  console.log(k,base[0],'match:',Object.keys(cand),'| title',base[3]===it.title,'date',base[2],it.date,'| audio same',base[4]===it.audio,'| link',base[5].slice(0,50),'|',it.link.slice(0,50),'| txt',base[6].slice(0,60)===it.desc.slice(0,60))
 }
})()

#!/usr/bin/env python3
"""Browser test of the smart search against the real index on bitcoinpodsearch.com.

  python3 tests/smart-search-live.py          the app.js and index.html in this repo, on live data
  python3 tests/smart-search-live.py --live   whatever is deployed

/api/log and Vercel analytics are always blocked, so tests never count as searches. Needs playwright and Chrome.
"""
import sys, os, re, urllib.parse
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BASE = 'https://www.bitcoinpodsearch.com'
LIVE = '--live' in sys.argv
fails = []

def check(name, ok, info=''):
    print('  ok  ' if ok else ' FAIL ', name, info)
    if not ok: fails.append(name)

WAIT = '''async()=>{for(let i=0;i<1200;i++){if(/result|Could not/.test(document.querySelector('#summary').textContent))break;await new Promise(r=>setTimeout(r,25))}
return {summary:document.querySelector('#summary').textContent,ms:Math.round(performance.now()),
rows:rows.map(r=>({k:r.m?(r.m.E>20000?'b':'s')+r.d:r.id,ch:r.channel,date:r.date,tier:r.tier??(r.channel==='op'?(r.pos>=0?0:1):r.t>=0?0:1),score:r.score,t:r.t??null}))}}'''
CARDS = '''()=>[...document.querySelectorAll('#hits article')].slice(0,12).map(a=>({show:a.querySelector('b').textContent,date:a.querySelector('time').textContent,title:a.querySelector('h2').textContent,time:a.querySelector('.lead button').textContent,html:a.querySelector('h2').innerHTML+' '+a.querySelector('.expanded p').innerHTML,text:a.querySelector('.expanded p').textContent}))'''

with sync_playwright() as p:
    br = p.chromium.launch(channel='chrome', headless=True)
    def run(q, cards=True, **params):
        cx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = cx.new_page()
        pg.route('**/api/log*', lambda r: r.abort()); pg.route('**/_vercel/insights/**', lambda r: r.abort())
        if not LIVE:
            pg.route('**/app.js*', lambda r: r.fulfill(path=ROOT + '/app.js', content_type='application/javascript'))
            pg.route(re.compile(r'bitcoinpodsearch\.com/(\?.*)?$'), lambda r: r.fulfill(path=ROOT + '/index.html', content_type='text/html'))
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE + '/?' + urllib.parse.urlencode({'q': q, **params}), wait_until='domcontentloaded')
        out = pg.evaluate(WAIT)
        if cards:
            for i in range(0, 12, 3): pg.evaluate('i=>document.querySelectorAll("#hits article")[i]?.scrollIntoView()', i); pg.wait_for_timeout(350)
            try: pg.wait_for_function('()=>![...document.querySelectorAll("#hits article")].slice(0,12).some(a=>a.querySelector("summary p").textContent==="Loading transcript…")', timeout=12000)
            except Exception: pass
            out['cards'] = pg.evaluate(CARDS)
        out['errs'] = errs; cx.close()
        n = {}
        for r in out['rows']: n[r['tier']] = n.get(r['tier'], 0) + 1
        print('\n##', q, params or '', '|', out['summary'], '|', out['ms'], 'ms | tiers', dict(sorted(n.items())))
        if cards and out['cards']:
            for c in out['cards'][:2]: print('   ', c['show'], '|', c['date'], '|', c['time'], '|', c['title'][:90], '|', c['text'][:170])
        check('no page errors', not errs, str(errs) if errs else '')
        return out
    tiers = lambda o: [r['tier'] for r in o['rows']]

    CASES = [('quantum computing', ['quantum']), ('what does Saylor say about quantum computing?', ['quantum', 'saylor']), ('self custody hardware wallet', ['custod', 'wallet|sign']),
             ('bitcoin treasury debt', ['treasur', 'debt']), ('ln channels', ['lightning|ln', 'channel']), ('btc etfs', ['etf|exchange']), ('miners capitulation', ['min(e|ing)', 'capitulat']),
             ('how does the lightning network work?', ['lightning']), ('is quantum computing a threat to bitcoin?', ['quantum', 'threat'])]
    for q, words in CASES:
        o = run(q); check('has results', len(o['rows']) > 0); check('tiers in order', tiers(o) == sorted(tiers(o)))
        timed = [c for c in o['cards'] if re.search(r'\d\d:\d\d:\d\d', c['time'])]
        loaded = [c for c in timed if not re.match('Transcript match|Show notes', c['text'])]
        check('transcript excerpts load', len(loaded) >= 0.75 * len(timed), f'{len(loaded)}/{len(timed)}')
        marks = [' '.join(re.findall('<mark>(.*?)</mark>', c['html'])).lower() for c in loaded]
        check('every loaded card is highlighted', all(marks))
        share = [sum(bool(re.search(w, m)) for m in marks) for w in words]
        check('highlights are the search words', all(share), f'{dict(zip(words, share))} of {len(marks)}')
    q = run('"proof of work"'); u = run('proof of work', cards=False)
    check('quoted phrase is exact only', set(tiers(q)) <= {0, 1} and all(re.search(r'<mark>proof.of.work', c['html'], re.I) for c in q['cards'] if 'Transcript match' not in c['text']))
    check('exact hits come first, same as the quoted search', [r['k'] for r in q['rows']] == [r['k'] for r in u['rows']][:len(q['rows'])])
    full = run('saylor quantum', cards=False); ids = lambda o: {r['k'] for r in o['rows']}
    pod = run('saylor quantum', cards=False, pod='3'); check('podcast filter', pod['rows'] and ids(pod) == {r['k'] for r in full['rows'] if r['ch'] == '3'})
    sp = run('saylor quantum', cards=False, scope='spoken'); check('transcripts only', sp['rows'] and all(r['ch'] == 'op' or r['t'] >= 0 for r in sp['rows']) and ids(sp) <= ids(full))
    no = run('saylor quantum', cards=False, scope='notes'); check('titles & notes only', no['rows'] and all(r['ch'] != 'op' and r['t'] == -1 for r in no['rows']) and ids(no) <= ids(full))
    def sorted_in_tiers(o, key): return all(key(a, b) for a, b in zip(o['rows'], o['rows'][1:]) if a['tier'] == b['tier'])
    old = run('saylor quantum', cards=False, sort='Oldest'); rel = run('saylor quantum', cards=False, sort='Relevant')
    check('newest / oldest / relevant', sorted_in_tiers(full, lambda a, b: a['date'] >= b['date']) and sorted_in_tiers(old, lambda a, b: a['date'] <= b['date']) and sorted_in_tiers(rel, lambda a, b: a['score'] >= b['score']) and ids(old) == ids(rel) == ids(full))
    br.close()
print('\nFAILED: ' + ', '.join(fails) if fails else '\nALL PASSED'); sys.exit(bool(fails))

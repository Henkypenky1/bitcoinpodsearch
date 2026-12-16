import sys,time
from playwright.sync_api import sync_playwright
base=sys.argv[1]; q=sys.argv[2]
with sync_playwright() as p:
    br=p.chromium.launch(channel="chrome",headless=True)
    ctx=br.new_context(viewport={"width":1280,"height":800})
    ctx.route("**/api/log*",lambda r:r.abort()); pg=ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto(base+"/?q="+q,wait_until="networkidle")
    pg.wait_for_function("document.querySelector('#summary').textContent && !document.querySelector('#summary').textContent.startsWith('Searching')",timeout=120000)
    print('summary:',pg.inner_text('#summary'))
    cards=pg.query_selector_all('#hits article')
    for c in cards[:5]:
        print(' -',c.query_selector('b').inner_text(),'|',c.query_selector('time').inner_text(),'|',c.query_selector('h2').inner_text()[:50],'| btn',c.query_selector('.actions button').inner_text())
    sp=[c for c in cards if c.query_selector('b').inner_text()=='Bitcoin Today']
    if sp:
        with ctx.expect_page(timeout=10000) as np: sp[0].query_selector('.actions button').click()
        print('opened:',np.value.url)
        pg.wait_for_timeout(3000)
        print('excerpt:',sp[0].query_selector('p').inner_text()[:200])
        print('link:',sp[0].query_selector('.expanded a').inner_text(), sp[0].query_selector('.expanded a').get_attribute('href'))
    opts=pg.eval_on_selector_all('#show option','o=>o.map(x=>x.textContent)')
    print('show options with Bitcoin Today:', 'Bitcoin Today' in opts, len(opts))
    print('errors',errs)
    br.close()

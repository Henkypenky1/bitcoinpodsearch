#!/usr/bin/env python3
"""Find un-transcribed Spaces for the configured shows, download, transcribe, store.
Usage: process.py [--hours H] [--only s1,s2] [sid ...]
 - candidate Space ids come from queue.txt (one id per line; written by discovery) plus any args
 - metadata (title, host, start time, replay availability) via yt-dlp --dump-json (no X API needed)
 - stops starting new Spaces after H hours (default 3) so a daily run stays bounded; the rest waits for the next run
"""
import json, os, re, sys, glob, subprocess, time, shutil, datetime
from concurrent.futures import ThreadPoolExecutor
D=os.path.dirname(os.path.abspath(__file__)); os.chdir(D)
os.environ['HF_HUB_OFFLINE']='1'
YTDLP=shutil.which('yt-dlp') or os.path.expanduser('~/.local/bin/yt-dlp')
shows=json.load(open('shows.json'))
args=sys.argv[1:]; hours=3.0; only=None; extra=[]
while args:
    a=args.pop(0)
    if a=='--hours': hours=float(args.pop(0))
    elif a=='--only': only=set(args.pop(0).split(','))
    else: extra.append(a)
os.makedirs('meta',exist_ok=True); os.makedirs('eps',exist_ok=True)
def log(*x): print(datetime.datetime.now().strftime('%H:%M:%S'),*x,flush=True)
def meta(sid):
    f=f'meta/{sid}.json'
    try: ok=json.load(open(f)).get('live_status')=='was_live'
    except Exception: ok=False
    if not ok:
        r=subprocess.run([YTDLP,'-q','--no-warnings','--skip-download','--dump-json',f'https://x.com/i/spaces/{sid}'],capture_output=True,text=True,stdin=subprocess.DEVNULL)
        open(f,'w').write(r.stdout); open(f'meta/{sid}.err','w').write(r.stderr)
    try: return json.load(open(f))
    except Exception: return None
def classify(d):
    for s in shows:
        if s['uploaders'] and d.get('uploader_id') not in s['uploaders']: continue
        if re.search(s['title'],d.get('title',''),re.I): return s
def started(d): return int(d.get('release_timestamp') or d.get('timestamp') or 0)
cands=set(extra)
if os.path.exists('queue.txt'): cands|=set(open('queue.txt').read().split())
cands|=set(os.path.basename(f)[:-5] for f in glob.glob('meta/*.json'))
todo=[]
with ThreadPoolExecutor(6) as ex:
    for sid,d in zip(sorted(cands),ex.map(meta,sorted(cands))):
        if not d or d.get('live_status')!='was_live': continue
        s=classify(d)
        if not s or (only and s['key'] not in only): continue
        if os.path.exists(f'eps/{sid}/transcript.json'): continue
        todo.append((s['key'],-started(d),sid,s))
todo.sort()   # by show order, newest first
log('to transcribe:',len(todo))
def download(sid):
    os.makedirs(f'eps/{sid}',exist_ok=True)
    out=f'eps/{sid}/audio.m4a'
    if os.path.exists(out): return out
    r=subprocess.run([YTDLP,'-q','--no-warnings','-N','8','-f','bestaudio/best','-o',f'eps/{sid}/dl.%(ext)s',f'https://x.com/i/spaces/{sid}'],capture_output=True,text=True,stdin=subprocess.DEVNULL)
    got=[f for f in glob.glob(f'eps/{sid}/dl.*') if not f.endswith('.part')]
    if r.returncode or not got: log('download failed',sid,r.stderr[-200:]); return None
    os.rename(got[0],out); return out
t0=time.time(); done=0
AHEAD=3; pool=ThreadPoolExecutor(AHEAD); futs={}
for idx,(k,_,sid,s) in enumerate(todo):
    if time.time()-t0>hours*3600: log('time budget reached; left for next run:',len(todo)-idx); break
    for j in range(idx,min(idx+AHEAD+1,len(todo))):
        if j not in futs: futs[j]=pool.submit(download,todo[j][2])
    src=futs.pop(idx).result()
    if not src: continue
    d=json.load(open(f'meta/{sid}.json'))
    prompt=f"{s['name']}, an X Space about Bitcoin."
    NW=3
    ps=[subprocess.Popen(['python3','txwin.py',str(i),str(NW),src,f'eps/{sid}',prompt],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=open(f'eps/{sid}/tx{i}.log','w')) for i in range(NW)]
    if any(p.wait() for p in ps):
        # one retry (e.g. a worker killed for memory); finished windows are kept
        ps=[subprocess.Popen(['python3','txwin.py',str(i),str(NW),src,f'eps/{sid}',prompt],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=open(f'eps/{sid}/tx{i}.log','a')) for i in range(NW)]
        if any(p.wait() for p in ps): log('transcribe failed',sid); continue
    info=json.load(open(f'eps/{sid}/dur.json'))
    rows=[r for w in range(info['nwin']) for r in json.load(open(f'eps/{sid}/win{w:04d}.json'))]
    json.dump({'sid':sid,'show':k,'dur':info['dur'],'model':'faster-whisper small','rows':rows},open(f'eps/{sid}/transcript.json','w'))
    for f in glob.glob(f'eps/{sid}/win*.json')+glob.glob(f'eps/{sid}/part*.json')+[src,f'eps/{sid}/dur.json']: os.remove(f)
    done+=1; log('done',k,sid,datetime.date.fromtimestamp(started(d)),f"{info['dur']/3600:.1f}h",len(rows),'segments')
log('finished',done,'of',len(todo))

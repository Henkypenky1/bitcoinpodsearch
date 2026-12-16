# One-time: reuse transcripts already on the box (Bitcoin Today clip routine, earlier Fred Krueger work)
import json,os,glob,re,datetime,subprocess
D=os.path.dirname(os.path.abspath(__file__)); os.chdir(D)
BT='/workspace/bitcoin-today-clip/'; FR='/workspace/fred-spaces/'
shows=json.load(open('shows.json'))
def classify(d):
    for s in shows:
        if s['uploaders'] and d.get('uploader_id') not in s['uploaders']: continue
        if re.search(s['title'],d.get('title',''),re.I): return s['key']
def save(sid,k,rows,dur,src):
    os.makedirs(f'eps/{sid}',exist_ok=True)
    rows.sort(key=lambda r:r[0])
    json.dump({'sid':sid,'show':k,'dur':dur,'model':src,'rows':rows},open(f'eps/{sid}/transcript.json','w'))
n=0
for f in glob.glob('meta/*.json'):
    try: d=json.load(open(f))
    except Exception: continue
    k=classify(d); sid=d['id']
    if k!='s1' or os.path.exists(f'eps/{sid}/transcript.json'): continue
    day=datetime.date.fromtimestamp(int(d.get('release_timestamp') or d['timestamp'])).isoformat()
    p=BT+day
    if not os.path.exists(p+'/transcript.json'): continue
    trs=sorted(glob.glob(p+'/tr[0-9].json'))
    if trs:
        parts=[json.load(open(t)) for t in trs]; rows=[]
        for i,pt in enumerate(parts):
            cut=parts[i+1][0]['start'] if i+1<len(parts) and parts[i+1] else 1e9
            rows+=[[round(s['start'],2),s['text']] for s in pt if s['start']<cut]
    else:
        rows=[[round(s['start'],2),s['text']] for s in json.load(open(p+'/transcript.json'))]
    if os.path.exists(p+'/transcript2.json'):   # second pass that filled silent gaps
        rows+=[[round(s['start'],2),s['text']] for s in json.load(open(p+'/transcript2.json'))]
    dur=max(r[0] for r in rows)
    save(sid,k,rows,dur,'faster-whisper small (Bitcoin Today clip routine)'); n+=1
print('bitcoin today imported',n)
m=0
for info in glob.glob(FR+'*.info.json'):
    sid=os.path.basename(info).split('.')[0]; t=FR+sid+'.txt'
    if not os.path.exists(t) or os.path.exists(f'eps/{sid}/transcript.json'): continue
    if not os.path.exists(f'meta/{sid}.json') or os.path.getsize(f'meta/{sid}.json')==0:
        r=subprocess.run(['yt-dlp','-q','--no-warnings','--skip-download','--dump-json',f'https://x.com/i/spaces/{sid}'],capture_output=True,text=True,stdin=subprocess.DEVNULL)
        open(f'meta/{sid}.json','w').write(r.stdout)
    try: d=json.load(open(f'meta/{sid}.json'))
    except Exception: print('fred replay gone',sid); continue
    rows=[]
    for line in open(t):
        mm=re.match(r'\[(\d+):(\d\d):(\d\d)\]\s*(.*)',line)
        if mm and mm.group(4).strip(): rows.append([int(mm.group(1))*3600+int(mm.group(2))*60+int(mm.group(3)),mm.group(4).strip()])
    save(sid,'s2',rows,rows[-1][0] if rows else 0,'faster-whisper base (earlier Fred Krueger work)'); m+=1
print('fred imported',m)

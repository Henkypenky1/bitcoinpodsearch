#!/usr/bin/env python3
"""Make deploy/manifest.json: every production file, as a sha reference when unchanged or inline when new/changed.
Production file list = prod-files.json (updated by record.py after each successful deploy)."""
import json,hashlib,os,glob,base64,sys
D=os.path.dirname(os.path.abspath(__file__)); os.chdir(D)
prod={x['file']:x for x in json.load(open('prod-files.json'))}
site={'app.js':'app.js'}
for f in glob.glob('site/**/*',recursive=True):
    if os.path.isfile(f): site[os.path.relpath(f,'site')]=f
files=dict(prod); inline=[]
for rel,p in sorted(site.items()):
    b=open(p,'rb').read(); s=hashlib.sha1(b).hexdigest()
    entry={'file':rel,'sha':s,'size':len(b)}
    if rel in prod and prod[rel]['sha']==s: continue
    files[rel]=entry
    text=rel.endswith(('.js','.json','.txt','.html','.css'))
    if not text:
        os.makedirs('deploy/b64',exist_ok=True)
        bp='deploy/b64/'+rel.replace('/','_')+'.b64'
        open(bp,'w').write(base64.encodebytes(b).decode())   # 76-char lines
        inline.append({'file':rel,'sha':s,'size':len(b),'encoding':'base64','src':os.path.join(D,bp)})
    else:
        inline.append({'file':rel,'sha':s,'size':len(b),'encoding':'utf-8','src':os.path.join(D,p)})
payload=sum(x['size']*(4/3 if x['encoding']=='base64' else 1) for x in inline)
os.makedirs('deploy',exist_ok=True)
json.dump({'refs':[v for k,v in sorted(files.items()) if k not in {x['file'] for x in inline}],'inline':inline,'all':[files[k] for k in sorted(files)]},open('deploy/manifest.json','w'))
print('files',len(files),'inline',len(inline),'payload MB',round(payload/1e6,2))
if payload>14.5e6: print('TOO BIG for one createDeployment call (16 MB cap): deploy fewer new Spaces per run'); sys.exit(2)

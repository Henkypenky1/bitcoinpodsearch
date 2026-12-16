#!/usr/bin/env python3
# After a deploy is verified: the manifest's full file list becomes the production list (next deploy references these by sha).
import json,os,shutil,datetime
D=os.path.dirname(os.path.abspath(__file__)); os.chdir(D)
m=json.load(open('deploy/manifest.json'))
if os.path.exists('prod-files.json'): shutil.copy('prod-files.json','prod-files.prev.json')
json.dump(m['all'],open('prod-files.json','w'),indent=0)
print('recorded',len(m['all']),'files',datetime.datetime.now())

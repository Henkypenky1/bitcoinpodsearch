#!/bin/bash
# Fetch each show host's X avatar (from a Space's yt-dlp metadata) as a 100x100 cover, like the other covers.
cd "$(dirname "$0")"; mkdir -p site/covers
python3 - <<'PY' | while read key url; do [ -s site/covers/$key.jpg ] && continue; curl -s -m 20 -o /tmp/cv.$key "$url" && ffmpeg -v error -y -i /tmp/cv.$key -vf scale=100:100 -q:v 4 site/covers/$key.jpg && echo cover $key; done
import json,glob
shows=json.load(open('shows.json'))
for s in shows:
    for f in glob.glob('meta/*.json'):
        try: d=json.load(open(f))
        except Exception: continue
        if d.get('uploader_id')==s['host'] and d.get('thumbnail'):
            print(s['key'],d['thumbnail']); break
PY

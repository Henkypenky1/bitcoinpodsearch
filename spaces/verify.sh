#!/bin/bash
# Post-deploy checks for Bitcoin Pod Search (plain HTTP + a headless search with /api/log blocked so no fake search is logged).
cd "$(dirname "$0")"
S=https://www.bitcoinpodsearch.com
want=$(sha1sum site/spaces.bin | cut -c1-40)
for i in $(seq 1 60); do got=$(curl -s "$S/spaces.bin?v=$RANDOM" | sha1sum | cut -c1-40); [ "$got" = "$want" ] && break; sleep 6; done
fail=0; chk() { if [ "$2" = "$3" ]; then echo "ok   $1 ($2)"; else echo "FAIL $1 got $2 want $3"; fail=1; fi; }
chk 'new spaces.bin live' "$got" "$want"
chk home $(curl -s -o /dev/null -w '%{http_code}' -L $S/) 200
chk app.js $(curl -s $S/app.js | sha1sum | cut -c1-40) $(sha1sum app.js | cut -c1-40)
for f in terms.bin terms2.bin catalog.bin archive.bin captions.json $(python3 -c "import json;print(' '.join(c['name']+'.bin' for c in json.load(open('state.json'))['chunks']))"); do chk $f $(curl -s -o /dev/null -w '%{http_code}' $S/$f) 200; done
read id t q <<< $(python3 - <<'PY'
import json,os,re
st=json.load(open('state.json')); id=st['chunks'][-1]['ids'][-1]; sid=id[2:]
rows=json.load(open(f'eps/{sid}/transcript.json'))['rows']
r=next(r for r in rows[len(rows)//3:] if len(re.findall(r'[A-Za-z0-9]+',r[1]))>=8)
w=re.findall(r'[A-Za-z0-9]+',r[1])
print(id,int(r[0]),'%20'.join(w[2:6]))
PY
)
chk "tx/$id.txt" $(curl -s -o /dev/null -w '%{http_code}' $S/tx/$id.txt) 200
chk 'excerpt (space)' $(curl -s -o /dev/null -w '%{http_code}' "$S/api/excerpt?id=$id&t=$t") 200
chk 'excerpt (podcast)' $(curl -s -o /dev/null -w '%{http_code}' "$S/api/excerpt?id=nope&t=1") 404
chk 'api/log alive (GET not allowed)' $(curl -s -o /dev/null -w '%{http_code}' $S/api/log) 405
chk 'api/delta' $(curl -s -o /dev/null -w '%{http_code}' "$S/api/delta?f=json") 200
chk 'cron /api/update alive (needs secret)' $(curl -s -o /dev/null -w '%{http_code}' $S/api/update) 401
out=$(python3 livetest.py $S "$q" 2>&1); echo "$out" | head -8
echo "$out" | grep -q '^summary: [1-9]' && echo "$out" | grep -q 'errors \[\]' || { echo 'FAIL live search'; fail=1; }
exit $fail

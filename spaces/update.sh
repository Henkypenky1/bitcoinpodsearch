#!/bin/bash
# Bitcoin Pod Search: add new recorded X Spaces (box side; costs $0).
#   1. new Space ids in queue.txt (the daily routine writes them from an X search, see NOTES.md); known ids in meta/ are rechecked too
#   2. process.py: yt-dlp metadata -> show match (shows.json) -> download replay -> faster-whisper small transcript (eps/<id>/transcript.json)
#   3. build.js: spaces.bin + sw*.bin + tx/*.txt + captions.json into site/
#   4. prepare.py: deploy/manifest.json (sha refs for unchanged production files, inline for new/changed ones)
# Deploying is one Vercel createDeployment call made by the routine (NOTES.md, Deploy), then record.py.
# Usage: update.sh [hours=3]   exit 0 = nothing new, 10 = ready to deploy, anything else = error
set -eo pipefail
cd "$(dirname "$0")"
H=$1; [ -z "$H" ] && H=3
mkdir -p logs
exec > >(tee -a logs/update-$(date +%Y%m%d).log) 2>&1
echo "== $(date) update.sh hours=$H"
count() { python3 -c "import json;print(sum(len(c['ids']) for c in json.load(open('state.json'))['chunks']))"; }
before=$(count)
python3 process.py --hours "$H"
curl -sf -o base/captions.json.new https://www.bitcoinpodsearch.com/captions.json && mv base/captions.json.new base/captions.json
./covers.sh
node build.js
after=$(count)
echo "spaces indexed: before=$before after=$after"
if [ "$after" = "$before" ]; then echo 'nothing new to deploy'; exit 0; fi
python3 prepare.py
echo "READY TO DEPLOY: $((after-before)) new Spaces (deploy/manifest.json)"
exit 10

#!/bin/bash
# Usage: top-searches.sh [days=30] [n=50] -> JSON of top searches (secret read from $CRON_SECRET, never printed)
curl -s -H "Authorization: Bearer ${CRON_SECRET:?set CRON_SECRET}" "https://www.bitcoinpodsearch.com/api/searches?days=${1:-30}&n=${2:-50}"

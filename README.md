# Bitcoin Pod Search

Search inside Bitcoin podcasts and X Spaces by what was said.

Live site: https://www.bitcoinpodsearch.com

## Contribute transcripts

Help transcribe the podcast episodes that don't have transcripts yet: give your AI agent the prompt `Get https://www.bitcoinpodsearch.com/protocol.txt and tell me the next steps.` The protocol is in [`protocol.txt`](protocol.txt) (mirrored in [CONTRIBUTE.md](CONTRIBUTE.md)). The live status board and contributor leaderboard are at [bitcoinpodsearch.com/contribute](https://www.bitcoinpodsearch.com/contribute), and the transcription queue is in [`queue/`](queue/shows.json).

## How it works

- **Podcast transcripts.** Each podcast's RSS feed is read, and transcripts are taken from the feed's `<podcast:transcript>` tag. Transcripts are split into words with timestamps and packed into a compact static search index (`catalog.bin`, `terms.bin`, ...).
- **X Spaces.** Recorded Spaces from a few Bitcoin shows are downloaded and transcribed with [faster-whisper](https://github.com/SYSTRAN/faster-whisper), then added to the same index as Spaces chunks (`spaces.bin`, `sw1.bin`, ...).
- **Search.** The browser downloads the index and searches it entirely client-side, so results are instant. `/api/excerpt` fetches the transcript around a match so you can read the context, and the play button jumps to that moment.
- **Daily updates.** A [Vercel Cron](https://vercel.com/docs/cron-jobs) job calls `/api/update` once a day. It checks every feed for new episodes, indexes any transcripts that are available, and stores the result as a "delta" in Vercel Blob. The site merges that delta with the static index. New Spaces are transcribed separately and added on the next deploy.

The search index itself is **built by the pipeline** and is not stored in this repository. This repo contains the code only.

## Repository layout

```
index.html, app.js, style.css     Site frontend
api/                              Vercel functions: update (cron), delta, excerpt, log, searches
lib/                              Shared feed parsing, transcript reading and tokenising code
feeds.json                        Podcast RSS feed list used by the daily update
pipeline/                         Feed discovery, index build and local test scripts
spaces/                           X Spaces discovery, transcription and index build scripts
scripts/top-searches.sh           Owner-only lookup of top searches (needs CRON_SECRET)
```

## Run locally

Requires Node.js 18+.

```bash
git clone https://github.com/matteopelleg/bitcoinpodsearch.git
cd bitcoinpodsearch
npm install
cp .env.example .env.local   # fill in values if you need the API functions
npx vercel dev               # serves the site and the /api functions
```

Without the Vercel CLI you can serve the static files with any static server, for example `python3 -m http.server 8000`. Search needs the index files (`catalog.bin`, `terms.bin`, `captions.json`, covers, ...), which are produced by the pipeline and are not in this repo.

## Environment variables

| Name | Used by | Purpose |
|---|---|---|
| `CRON_SECRET` | `/api/update`, `/api/searches` | Bearer token that protects the cron endpoint and the owner-only searches endpoint |
| `BLOB_READ_WRITE_TOKEN` | `/api/update`, `/api/delta`, `/api/excerpt`, `/api/log`, `/api/searches` | Access to the Vercel Blob store that holds the daily delta and search logs |

## Spaces transcription

The scripts in `spaces/` need Python 3, `yt-dlp`, `ffmpeg` and `faster-whisper`. `spaces/update.sh` processes queued Space ids, transcribes them and rebuilds the Spaces index.

## License

Code is released under the [MIT License](LICENSE). The DM Sans font (`dm.ttf`) is licensed under the SIL Open Font License 1.1 (see `OFL.txt`). Podcast and Spaces audio, transcripts and artwork belong to their respective owners.

---

Built by Matteo Pellegrini

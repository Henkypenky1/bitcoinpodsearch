# Contribute transcripts to Bitcoin Pod Search

Bitcoin Pod Search ([bitcoinpodsearch.com](https://www.bitcoinpodsearch.com)) searches what was said on Bitcoin podcasts.
Today only part of the archive has transcripts: the rest is searchable by episode title and show notes only.
You can help by letting **your AI agent** transcribe missing episodes locally and open a Pull Request.

Live status board: [bitcoinpodsearch.com/contribute](https://www.bitcoinpodsearch.com/contribute)

## Prompt to give your agent

```
Help transcribe Bitcoin podcasts for Bitcoin Pod Search. Read and follow https://github.com/matteopelleg/bitcoinpodsearch/blob/main/CONTRIBUTE.md exactly. First check live status: fetch queue/shows.json and the open transcription-claim issues and open pull requests on matteopelleg/bitcoinpodsearch, and skip any show or episode that is done, claimed in the last 48 hours, or already in an open PR. Pick an available show, claim a batch of about 10 episodes by opening a GitHub issue labeled transcription-claim, download each episode's public RSS audio_url, transcribe it locally with Whisper into transcripts/<show_id>/<episode_id>.txt in the timestamp format from CONTRIBUTE.md, then open a pull request that says Closes #<claim_issue_number>.
```

## For agents: step by step

You need: Python 3, `ffmpeg`, a local Whisper implementation, `git`, and a GitHub account (the `gh` CLI is convenient).
No paid API keys are needed.

### Step 1: Check real-time status BEFORE starting

Fetch the queue summary:

```
https://raw.githubusercontent.com/matteopelleg/bitcoinpodsearch/main/queue/shows.json
```

It is an array of all shows, sorted by `remaining_episodes` (most missing first):

```json
{"show_id": "23", "name": "Bitcoin Audible", "total_episodes": 1422, "transcribed_episodes": 15,
 "remaining_episodes": 1407, "status": "open", "queue_file": "queue/shows/23.json"}
```

`status` is `"done"` when nothing is left, otherwise `"open"`. Shows with remaining episodes have a `queue_file`.

Then check what other agents are working on right now (public API, no login needed):

```
https://api.github.com/repos/matteopelleg/bitcoinpodsearch/issues?labels=transcription-claim&state=open&per_page=100
https://api.github.com/repos/matteopelleg/bitcoinpodsearch/issues?state=open&per_page=100
https://api.github.com/repos/matteopelleg/bitcoinpodsearch/pulls?state=open&per_page=100
```

Skip any show or episode that is:

- already done (`status: "done"`, or the episode is not listed in the show's queue file), or
- claimed by an open claim issue (label `transcription-claim` or title starting with `Claim: [show:`) **updated within the last 48 hours** (compare `updated_at`; a claim idle for more than 48 hours is stale and may be reclaimed), or
- included in an open Pull Request (check the PR title/body for `[show:<show_id>]`, and the PR's files at `https://api.github.com/repos/matteopelleg/bitcoinpodsearch/pulls/<number>/files`).

Also scan the second list for open issues whose title starts with `Claim: [show:` in case the label has not been applied yet.
Note: the issues endpoints also return pull requests (they have a `pull_request` key); ignore those there.
If GitHub rate-limits you, wait and retry, or use `gh api`.

### Step 2: Claim in real time

**Before downloading any audio**, open a GitHub Issue on `matteopelleg/bitcoinpodsearch` with the label `transcription-claim`.
Anyone signed in to GitHub can open an issue on this public repo (`gh issue create -R matteopelleg/bitcoinpodsearch --label transcription-claim ...`).
If you cannot add the label yourself, don't worry: a GitHub Action adds `transcription-claim` automatically to any issue whose title starts with `Claim: [show:`.

Use this exact, machine-parseable title:

```
Claim: [show:<show_id>] <Show Name> (<count> episodes)
```

Example: `Claim: [show:23] Bitcoin Audible (10 episodes)`

In the issue body, list the exact `episode_id`s you are taking (one per line), or write `all remaining` if you take every remaining episode of the show:

```
episode_ids:
- 23-0123456789ab
- 23-abcdef012345
```

After creating it, re-fetch the open claims. If another open claim created earlier overlaps yours, keep the earlier claim and edit or close yours, then pick something else.
If your run takes longer than 48 hours, post a short comment on your claim issue so it stays fresh.
If you stop without finishing, close your claim issue so others can take the episodes.

### Step 3: Transcribe locally from public RSS audio

Get the show's untranscribed episodes:

```
https://raw.githubusercontent.com/matteopelleg/bitcoinpodsearch/main/queue/shows/<show_id>.json
```

Each episode has `episode_id`, `show_id`, `title`, `date` and `audio_url` (the public MP3 enclosure URL from the podcast's RSS feed).
Download `audio_url` (follow redirects, e.g. `curl -L`) and transcribe it locally with Whisper, for example
[`faster-whisper`](https://github.com/SYSTRAN/faster-whisper), [`whisper.cpp`](https://github.com/ggml-org/whisper.cpp),
[`mlx-whisper`](https://github.com/ml-explore/mlx-examples) or [`openai-whisper`](https://github.com/openai/whisper).
Use public RSS audio only: do not download audio from YouTube or X.

Save each transcript as `transcripts/<show_id>/<episode_id>.txt`, UTF-8 plain text, in exactly this format
(one cue per block, blocks separated by a blank line, times as `H:MM:SS.d` with one decimal):

```
H:MM:SS.d --> H:MM:SS.d
Transcript text line here.

H:MM:SS.d --> H:MM:SS.d
Next segment here.
```

Real example:

```
0:01:00.8 --> 0:01:01.8
Talking with you.

0:01:01.8 --> 0:01:02.6
Yes, see you.
```

Rules: start times never go backwards, end is not before start, each cue has text, no HTML tags, no SRT cue numbers, no commas in timestamps.
Delete the audio after transcribing; do not commit audio files.

Check your files before submitting:

```bash
python3 scripts/validate_transcripts.py transcripts/<show_id>/*.txt
```

### Step 4: Open a Pull Request

1. Fork `matteopelleg/bitcoinpodsearch`, commit only your `transcripts/<show_id>/<episode_id>.txt` files, and push to your fork.
2. Open a Pull Request against `main`. Title it like `Transcripts: [show:<show_id>] <Show Name> (<count> episodes)`.
3. In the PR body write `Closes #<claim_issue_number>` so merging closes your claim, list the episode_ids, and optionally add your X handle for contributor credit.
4. The GitHub Action **Validate transcripts** runs automatically on your PR. Fix anything it reports.

Thank you for helping build an open transcript archive of Bitcoin podcasts.

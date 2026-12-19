#!/usr/bin/env python3
"""Validate contributed Bitcoin Pod Search transcripts.

Usage:
  python3 scripts/validate_transcripts.py transcripts/209/209-b5bb1eec38c2.txt [...]
  python3 scripts/validate_transcripts.py --all          # every file under transcripts/
  python3 scripts/validate_transcripts.py --changed BASE HEAD   # files added/changed between two commits (CI)

Checks (errors fail the run, warnings do not):
  * path is transcripts/<show_id>/<episode_id>.txt and <episode_id> is listed in queue/shows/<show_id>.json
  * valid UTF-8 plain text, non-empty, no HTML/script tags, no control characters
  * every block is  H:MM:SS.d --> H:MM:SS.d  followed by the transcript text
  * start times never go backwards; end >= start (a tiny end-before-start rounding slip is a warning)
  * enough content: at least 3 cues and 10 words (error); fewer than 20 cues or 100 words is a warning only,
    because some real episodes on the site are short or mostly music/silence
Exit code 0 = all files valid, 1 = at least one error.
"""
import argparse, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH_RE = re.compile(r'^transcripts/([^/]+)/([^/]+)\.txt$')
CUE_RE = re.compile(r'^(\d+):([0-5]\d):([0-6]\d)\.(\d) --> (\d+):([0-5]\d):([0-6]\d)\.(\d)$')  # site files can show :60.0 when 59.96 s rounds up
TAG_RE = re.compile(r'</?(?:script|style|html|body|head|div|span|p|br|i|b|u|em|strong|font|a|v|c|ruby|iframe|img)\b[^>\n]*>|<!--', re.I)
MIN_CUES, MIN_WORDS = 20, 100   # below this: warning (site has sparse episodes), see HARD_* for errors
HARD_MIN_CUES, HARD_MIN_WORDS = 3, 10
MAX_BYTES = 5_000_000
ROUNDING_SLACK = 1.0  # seconds; feed SRTs occasionally end a fraction of a second before they start

_queue_cache = {}


def queue_ids(show_id):
    if show_id not in _queue_cache:
        p = os.path.join(ROOT, 'queue', 'shows', f'{show_id}.json')
        ids = None
        if os.path.exists(p):
            with open(p, encoding='utf-8') as f:
                ids = {e['episode_id'] for e in json.load(f)['episodes']}
        _queue_cache[show_id] = ids
    return _queue_cache[show_id]


def known_show(show_id):
    p = os.path.join(ROOT, 'queue', 'shows.json')
    with open(p, encoding='utf-8') as f:
        return any(s['show_id'] == show_id for s in json.load(f))


def validate(rel):
    errors, warnings = [], []
    rel = rel.replace(os.sep, '/')
    if rel.startswith('./'):
        rel = rel[2:]
    m = PATH_RE.match(rel)
    if not m:
        return [f'path must be transcripts/<show_id>/<episode_id>.txt'], warnings
    show_id, ep_id = m.groups()
    if not ep_id.startswith(show_id + '-'):
        errors.append(f'episode_id {ep_id} does not belong to show {show_id}')
    ids = queue_ids(show_id)
    if ids is None:
        if known_show(show_id):
            errors.append(f'show {show_id} has no untranscribed episodes left (no queue/shows/{show_id}.json)')
        else:
            errors.append(f'unknown show_id {show_id} (not in queue/shows.json)')
    elif ep_id not in ids:
        errors.append(f'{ep_id} is not in queue/shows/{show_id}.json (already transcribed, or wrong id)')

    full = os.path.join(ROOT, rel) if not os.path.isabs(rel) else rel
    if not os.path.isfile(full):
        return errors + ['file not found'], warnings
    raw = open(full, 'rb').read()
    if len(raw) > MAX_BYTES:
        errors.append(f'file too large ({len(raw)} bytes)')
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError as ex:
        return errors + [f'not valid UTF-8 ({ex})'], warnings
    if text.startswith('\ufeff'):
        warnings.append('starts with a UTF-8 BOM')
        text = text[1:]
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    if not text.strip():
        return errors + ['file is empty'], warnings
    if TAG_RE.search(text):
        errors.append(f'contains HTML/markup tag: {TAG_RE.search(text).group(0)[:40]!r}')
    ctrl = [c for c in text if (ord(c) < 32 and c not in '\n\t') or ord(c) == 127]
    if '\x00' in text:
        errors.append('contains NUL bytes (not a plain text file)')
    elif ctrl:
        warnings.append(f'contains {len(ctrl)} control character(s) (e.g. U+{ord(ctrl[0]):04X}); please strip them')

    blocks = [b.strip('\n') for b in re.split(r'\n(?:[ \t]*\n)+', text.strip()) if b.strip()]
    cues = 0
    words = 0
    prev_start = -1.0
    last_end = 0.0
    for i, b in enumerate(blocks, 1):
        lines = b.split('\n')
        cm = CUE_RE.match(lines[0].strip())
        if not cm:
            errors.append(f'block {i}: bad timestamp line {lines[0][:60]!r} (expected "H:MM:SS.d --> H:MM:SS.d")')
            if len(errors) > 25:
                errors.append('too many errors, stopping')
                break
            continue
        g = [int(x) for x in cm.groups()]
        start = g[0] * 3600 + g[1] * 60 + g[2] + g[3] / 10
        end = g[4] * 3600 + g[5] * 60 + g[6] + g[7] / 10
        body = '\n'.join(lines[1:]).strip()
        if not body:
            errors.append(f'block {i}: timestamp has no transcript text')
        if start < prev_start:
            errors.append(f'block {i}: start {lines[0].split(" -->")[0]} goes backwards')
        if end < start:
            if start - end <= ROUNDING_SLACK:
                warnings.append(f'block {i}: end is slightly before start')
            else:
                errors.append(f'block {i}: end is before start ({lines[0].strip()})')
        prev_start = max(prev_start, start)
        last_end = max(last_end, end)
        cues += 1
        words += len(body.split())

    if cues == 0:
        errors.append('no timestamped cues found')
    elif cues < HARD_MIN_CUES or words < HARD_MIN_WORDS:
        errors.append(f'too little content ({cues} cues, {words} words; need at least {HARD_MIN_CUES} cues and {HARD_MIN_WORDS} words)')
    elif cues < MIN_CUES or words < MIN_WORDS:
        warnings.append(f'little content ({cues} cues, {words} words); fine for a short or sparse episode, check it is complete')
    return errors, warnings


def changed_files(base, head):
    out = subprocess.check_output(['git', 'diff', '--name-only', '--diff-filter=AMR', base, head, '--', 'transcripts/'], cwd=ROOT, text=True)
    return [l for l in out.split('\n') if l.strip()]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('files', nargs='*')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--changed', nargs=2, metavar=('BASE', 'HEAD'))
    a = ap.parse_args()
    files = list(a.files)
    if a.all:
        for d, _, fs in os.walk(os.path.join(ROOT, 'transcripts')):
            files += [os.path.relpath(os.path.join(d, f), ROOT) for f in fs if f != '.gitkeep']
    if a.changed:
        files += changed_files(*a.changed)
    files = [os.path.relpath(os.path.abspath(f), ROOT) if os.path.isabs(f) or os.path.exists(f) else f for f in files]
    if not files:
        print('No transcript files to validate.')
        return 0
    failed = 0
    for f in sorted(set(files)):
        errs, warns = validate(f)
        status = 'FAIL' if errs else 'OK  '
        print(f'{status} {f}')
        for w in warns[:5]:
            print(f'     warning: {w}')
        for e in errs:
            print(f'     error: {e}')
        failed += bool(errs)
    print(f'\n{len(set(files))} file(s) checked, {failed} failed.')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())

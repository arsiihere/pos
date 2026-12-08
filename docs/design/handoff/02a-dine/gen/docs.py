"""Write strings-table.md (every key the frames use, en + ur) and INDEX.html (all frames by group). Run after build.py."""
import os, sys, json, html
sys.path.insert(0, os.path.dirname(__file__))
import dine
import frames_dine  # noqa: F401
import frames_review  # noqa: F401
from registry import FRAMES
for f in FRAMES:          # render once (no files) so every string is registered
    dine.L = f['lang']
    f['fn']()
dine.L = 'en'
ROOT = os.path.join(os.path.dirname(__file__), '..')
with open(os.path.join(ROOT, 'strings-table.md'), 'w') as fh:
    fh.write('# 02a-DINE string keys (en + ur)\n\nGenerated from the frames (`gen/dine.py` `s()`), so every key here is drawn somewhere. Numbers, money, times and table codes are never inside a string: they fill `{n}`-style slots and render LTR. `shell.*` keys exist in 02b-TK / 05-DESK with the same text. Urdu marked uncertain: `urdu-todo.md`.\n\n| Key | English | Urdu |\n|---|---|---|\n')
    for k in sorted(dine.STR):
        en, ur = dine.STR[k]
        fh.write(f'| `{k}` | {en.replace("|", "/")} | {ur.replace("|", "/")} |\n')
frames = json.load(open(os.path.join(ROOT, 'frames.json')))
groups = {}
for fr in frames:
    groups.setdefault(fr['group'], []).append(fr)
h = ['<!doctype html><html><head><meta charset="utf-8"><title>02a-DINE frames</title><style>body{font:15px/1.4 system-ui;margin:24px;background:#F8F1E7;color:#2A1A14}h2{margin:28px 0 10px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}a{color:inherit;text-decoration:none}figure{margin:0;background:#fff;border-radius:12px;padding:8px;box-shadow:0 1px 4px #0002}img{width:100%;max-height:420px;object-fit:contain;display:block;border-radius:6px;background:#eee}figcaption{padding:6px 2px 0}small{color:#7a6a60}</style></head><body><h1>02a-DINE · Dine in · ' + str(len(frames)) + ' frames</h1><p>Delta of 3 Dec 2026 (DELTA.md): asking for the bill never prints; the guest pays at the counter. The group <b>Post-pilot · collect and carry</b> is kept for later and is not part of the pilot build.</p>']
for g, frs in groups.items():
    h.append(f'<h2>{html.escape(g)} · {len(frs)}</h2><div class="g">')
    for fr in frs:
        h.append(f'<a href="design/{fr["stem"]}.dc.html"><figure><img loading="lazy" src="design/screens/{fr["stem"]}.png" alt=""><figcaption><b>{fr["stem"]}</b> <small>{fr["device"]} · {fr["lang"]} · {fr["state"]}</small><br>{html.escape(fr["title"])}</figcaption></figure></a>')
    h.append('</div>')
h.append('</body></html>')
open(os.path.join(ROOT, 'INDEX.html'), 'w').write(''.join(h))
print('docs ok', len(frames), 'frames', len(dine.STR), 'keys')

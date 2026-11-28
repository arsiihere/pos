"""Write strings-table.md (every new / reused key, en + ur) and INDEX.html (all frames by group). Run after build.py."""
import os, sys, json, html
sys.path.insert(0, os.path.dirname(__file__))
from strings import S
ROOT = os.path.join(os.path.dirname(__file__), '..')
with open(os.path.join(ROOT, 'strings-table.md'), 'w') as f:
    f.write('# 05-DESK string keys (en + ur)\n\nGenerated from `gen/strings.py`. Numbers, money, times, tokens, plates and bill numbers are never inside a string: they fill `{n}`-style slots and render LTR. `shell.*` keys marked in `strings.py` with `+` are new; the other `shell.*` keys exist in 02b-TK.\n\n| Key | English | Urdu |\n|---|---|---|\n')
    for k, (en, ur) in S.items():
        f.write(f'| `{k}` | {en.replace("|", "/")} | {ur.replace("|", "/")} |\n')
frames = json.load(open(os.path.join(ROOT, 'frames.json')))
groups = {}
for fr in frames:
    groups.setdefault(fr['group'], []).append(fr)
h = ['<!doctype html><html><head><meta charset="utf-8"><title>05-DESK frames</title><style>body{font:15px/1.4 system-ui;margin:24px;background:#F8F1E7;color:#2A1A14}h2{margin:28px 0 10px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:16px}a{color:inherit;text-decoration:none}figure{margin:0;background:#fff;border-radius:12px;padding:8px;box-shadow:0 1px 4px #0002}img{width:100%;display:block;border-radius:6px}figcaption{padding:6px 2px 0}small{color:#7a6a60}</style></head><body><h1>05-DESK · Cash desk · ' + str(len(frames)) + ' frames</h1>']
for g, frs in groups.items():
    h.append(f'<h2>{html.escape(g)} · {len(frs)}</h2><div class="g">')
    for fr in frs:
        h.append(f'<a href="design/{fr["stem"]}.dc.html"><figure><img loading="lazy" src="design/screens/{fr["stem"]}.png" alt=""><figcaption><b>{fr["stem"]}</b> <small>{fr["device"]} · {fr["lang"]} · {fr["state"]}</small><br>{html.escape(fr["title"])}</figcaption></figure></a>')
    h.append('</div>')
h.append('</body></html>')
open(os.path.join(ROOT, 'INDEX.html'), 'w').write(''.join(h))
print('docs ok', len(frames))

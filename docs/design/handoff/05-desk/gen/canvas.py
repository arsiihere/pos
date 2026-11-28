"""Write the Design-canvas copies of every frame and slip (`.dc.html` + canvas.json) into OUT.
Frames link one uploaded stylesheet (tokens + pulse-tk + pulse-desk, fonts as uploads); slips carry their own small CSS.
Usage: python3 gen/canvas.py <out_dir> <css_blob_url> <existing canvas.json or ->   (run from docs/design/handoff/05-desk)"""
import json, re, os, sys, html
from datetime import datetime, timezone
from PIL import Image

OUT, CSS, OLD = sys.argv[1], sys.argv[2], sys.argv[3]
MONO = '/_blob/9ca87f529c309e23e1307c0eb53e14ac'
os.makedirs(OUT, exist_ok=True)
SIZE = {'kiosk': (1920, 1080), 'tablet': (1280, 800), 'phone': (390, 844), 'sheet': (1920, 1650)}
PAGE = {'Desk': 'desk', 'Flows': 'flows', 'Manager': 'manager', 'Devices': 'devices', 'Review': 'review', 'Owner pilot additions': 'pilot', 'Owner round 2': 'r2'}


def clean(body):
    body = re.sub(r'(\s)(class|dir)=([A-Za-z][\w-]*)', r'\1\2="\3"', body)
    body = re.sub(r'<path d="([^"]*)"/>', r'<path d="\1"></path>', body)
    assert '{{' not in body
    return body


def dc(title, lang, head_extra, helmet, body, w, h):
    return f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<title>{html.escape(title)}</title>
<script src="./support.js"></script>
{head_extra}
</head>
<body>
<x-dc>
<helmet>
<style>
{helmet}
</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
'''


old = json.load(open(OLD)) if OLD != '-' else None
boards = dict(old['boards']) if old else {}
order = list(old['order']) if old else []
notes = dict(old['notes']) if old else {}
pages = list(old['pages']) if old else []
written = []

frames = json.load(open('frames.json'))
newpos = {'pilot': 0, 'r2': 0}
for f in frames:
    src = open(f'design/{f["stem"]}.dc.html').read()
    body = clean(src[src.index('<div class="fr'):src.rindex('</div>') + 6])
    w, h = SIZE[f['device']]
    path = ('Main' if f['stem'] == 'DeskPayCash' else f['stem']) + '.dc.html'
    open(os.path.join(OUT, path), 'w').write(dc(f['title'], f['lang'], f'<link rel="stylesheet" href="{CSS}">', 'body{margin:0}', body, w, h))
    written.append(path)
    if path not in boards:
        pg = PAGE[f['group']]
        if pg in ('pilot', 'r2'):
            i = newpos[pg]; newpos[pg] += 1
            x, y = (i % 4) * 2000, (i // 4) * 1240
        elif pg == 'devices':
            x, y = 1880, 1000
        else:
            raise SystemExit('no place for ' + path)
        boards[path] = {'x': x, 'y': y, 'w': w, 'h': h, 'title': f'{f["stem"]} · {f["title"]}', 'page': pg}
        order.append(path)

# slips
SLIPCSS_KEEP = None
slips = json.load(open('slips/paper.json'))
rows = [[s for s in slips if s['kind'] == 'before' and s['mm'] == '80'],
        [s for s in slips if s['kind'] == 'after' and s['mm'] == '80'],
        [s for s in slips if s['kind'] == 'after' and s['mm'] == '58']]
y = 0
for row in rows:
    x, rowh = 0, 0
    for s in row:
        name = f'Slip-{s["name"]}-{s["mm"]}'
        src = open(f'slips/html/{s["name"]}.{s["mm"]}.html').read()
        css = src[src.index('<style>') + 7:src.index('</style>')].replace('font-family:"DejaVu Sans Mono",monospace', 'font-family:"Slip Mono",monospace')
        css = '@font-face{font-family:"Slip Mono";src:url(' + MONO + ') format("woff2")}\n' + css.replace('body{margin:0;', 'body{margin:0;')
        body = src[src.index('<div class="wrap">'):src.rindex('</body>')]
        body = clean(body).replace('<br>', '<br/>')
        im = Image.open(f'slips/png/{s["name"]}.{s["mm"]}.png')
        w, h = im.size
        path = name + '.dc.html'
        body = f'<div style="width:{w}px; min-height:{h}px">{body}</div>'
        open(os.path.join(OUT, path), 'w').write(dc(s['title'], 'en', '', css, body, w, h))
        written.append(path)
        boards[path] = {'x': x, 'y': y, 'w': w, 'h': h, 'title': f'{s["title"]} · {s["mm"]} mm', 'page': 'slips'}
        if path not in order:
            order.append(path)
        x += w + 80
        rowh = max(rowh, h)
        if x > 9000:
            x = 0; y += rowh + 160; rowh = 0
    y += rowh + 400

for pid, name in [('pilot', 'Owner pilot additions'), ('r2', 'Owner round 2 (29 Nov)'), ('slips', 'Thermal slips')]:
    if not any(p['id'] == pid for p in pages):
        pages.append({'id': pid, 'name': name})
notes['tpilot'] = {'x': 0, 'y': -320, 'text': 'QR / wallet · to verify · scan-to-open · cash drop (owner, 29 Nov)', 'kind': 'title1', 'maxW': 7900, 'page': 'pilot'}
notes['tr2'] = {'x': 0, 'y': -320, 'text': 'Round 2 · service charge one tap · return from a paid bill · phone search · strict advances · desk-guard confirms (owner, 29 Nov)', 'kind': 'title1', 'maxW': 7900, 'page': 'r2'}
notes['tslips'] = {'x': 0, 'y': -320, 'text': 'Thermal slips · before (row 1) · after 80 mm (row 2) · after 58 mm (row 3)', 'kind': 'title1', 'maxW': 9000, 'page': 'slips'}
canvas = dict(old) if old else {'v': 3, 'createdOnFiles': {'v': 1, 'at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}, 'title': '05-DESK Cash desk', 'launch': {'view': 'canvas', 'page': 'desk'}, 'designSystems': []}
canvas.update(boards=boards, order=order, notes=notes, pages=pages)
json.dump(canvas, open(os.path.join(OUT, 'canvas.json'), 'w'), indent=1, ensure_ascii=False)
json.dump(written, open(os.path.join(OUT, '_written.json'), 'w'))
print(len(written), 'files;', len(boards), 'boards')

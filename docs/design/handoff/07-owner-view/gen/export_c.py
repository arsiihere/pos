"""Export the direction C canvas artboards (design-c/canvas/*.dc.html) to standalone HTML + PNG.
Fonts are local (design-c/fonts, from @fontsource), so the pages work offline.
Run: python3 gen/export_c.py   (needs Playwright + /usr/bin/google-chrome)"""
import re, pathlib, json
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'design-c'
FACES = ''.join(f"@font-face{{font-family:'Plus Jakarta Sans';font-weight:{w};src:url(fonts/plus-jakarta-sans-latin-{w}-normal.woff2) format('woff2')}}\n" for w in (400, 500, 600, 700, 800))
FACES += ''.join(f"@font-face{{font-family:'Noto Nastaliq Urdu';font-weight:{w};src:url(fonts/noto-nastaliq-urdu-arabic-{w}-normal.woff2) format('woff2')}}\n" for w in (400, 600, 700))

def standalone(src):
    title = re.search(r'<title>([^<]*)</title>', src).group(1)
    lang = re.search(r'<html lang="(\w+)"', src).group(1)
    hel = re.search(r'<helmet>(.*?)</helmet>', src, re.S).group(1)
    css = '\n'.join(re.findall(r'<style>(.*?)</style>', hel, re.S))
    body = src.split('</helmet>', 1)[1].split('</x-dc>', 1)[0]
    return (f'<!doctype html>\n<html lang="{lang}">\n<head>\n<meta charset="utf-8">\n<title>{title}</title>\n<style>\n{FACES}{css}\n</style>\n</head>\n<body>\n{body.strip()}\n</body>\n</html>\n', title)

out = []
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for f in sorted((ROOT / 'canvas').glob('*.dc.html')):
        name = f.name.replace('.dc.html', '')
        html, title = standalone(f.read_text())
        (ROOT / f'{name}.html').write_text(html)
        m = re.search(r'width: (\d+)px; height: (\d+)px', html)
        w, h = int(m.group(1)), int(m.group(2))
        pg = br.new_page(viewport={'width': w, 'height': h})
        pg.goto((ROOT / f'{name}.html').as_uri()); pg.evaluate('document.fonts.ready'); pg.wait_for_timeout(150)
        used = pg.evaluate('''() => { const r = document.body.firstElementChild; const b = r.getBoundingClientRect().top;
          let m = 0; for (const c of r.children) { if (getComputedStyle(c).position === 'absolute') continue; m = Math.max(m, c.getBoundingClientRect().bottom - b); } return Math.round(m); }''')
        pg.screenshot(path=str(ROOT / 'screens' / f'{name}.png'))
        pg.close()
        out.append({'file': f'{name}.html', 'png': f'screens/{name}.png', 'title': title, 'w': w, 'h': h, 'content_bottom': used})
    br.close()
(ROOT / 'frames.json').write_text(json.dumps(out, indent=1))
for o in out:
    flag = 'OVERFLOW' if o['content_bottom'] > o['h'] else ('slack %d' % (o['h'] - o['content_bottom']))
    print(f"{o['file']:32} {o['w']}x{o['h']}  {flag}")

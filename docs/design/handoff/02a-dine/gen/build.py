"""Build every frame to design/<stem>.dc.html and screenshot it to design/screens/<stem>.png.
Usage: python3 gen/build.py [stem-filter]   (needs Playwright + Chrome). Stems: <Screen>__<WxH>__<en|ur>."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import dine
import frames_dine  # noqa: F401  (registers)
import frames_review  # noqa: F401  (rotation + hostile review; reads screens/*.png, so it renders last)
from registry import FRAMES
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), '..', 'design')
SIZES = {'tl': (1280, 800), 'tp': (800, 1280), 'kiosk': (1920, 1080), 'phone': (390, 844), 'rot': (2640, 1400), 'sheet': (1920, 1080)}

flt = sys.argv[1] if len(sys.argv) > 1 else None
todo = [f for f in FRAMES if not flt or flt in f['stem']]
for f in todo:
    dine.L = f['lang']
    html = f['fn']()
    with open(os.path.join(ROOT, f['stem'] + '.dc.html'), 'w') as fh:
        fh.write(html)
    dine.L = 'en'

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for f in todo:
        w, h = SIZES[f['kind']]
        pg = b.new_page(viewport={'width': w, 'height': h})
        pg.goto('file://' + os.path.abspath(os.path.join(ROOT, f['stem'] + '.dc.html')))
        pg.wait_for_timeout(250)
        pg.query_selector('.fr').screenshot(path=os.path.join(ROOT, 'screens', f['stem'] + '.png'))
        pg.close()
        print('ok', f['stem'])
    b.close()

if not flt:
    json.dump([{k: v for k, v in f.items() if k != 'fn'} for f in FRAMES], open(os.path.join(ROOT, '..', 'frames.json'), 'w'), indent=1, ensure_ascii=False)

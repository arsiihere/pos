"""Writes strings-table.md and urdu-todo.md from gen/strings.py."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from strings import S
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cell = lambda x: x.replace('|', '\\|')
rows = ['# 07 Owner View · strings (en + ur)', '',
        'Generated from `gen/strings.py` (`python3 gen/docs.py`). **Source:**',
        '- `desk` = an existing key in `features/desk/strings.gen.ts`; reuse it as built (ON-5).',
        '- `app` = an existing owner-app / hub key.',
        '- `new` = add it: `owner_view.*` and `errors.*` to `apps/client/src/i18n/{en,ur}.ts`, `admin.*` to `apps/hub/src/lib/strings.ts`.',
        '', '| Key | Source | English | Urdu |', '|---|---|---|---|']
for k, (en, ur, src) in S.items():
    rows.append(f'| `{k}` | {src} | {cell(en)} | {cell(ur)} |')
open(os.path.join(ROOT, 'strings-table.md'), 'w').write('\n'.join(rows) + '\n')
new = [(k, en, ur) for k, (en, ur, src) in S.items() if src == 'new']
todo = ['# 07 Owner View · Urdu for native review', '',
        f'There are **{len(new)} new keys**. Every Urdu text below is a draft by the designer and needs a native reader before launch.',
        '',
        'Keys from the desk (`desk` / `app` in strings-table.md) are not listed here: they already passed the desk rounds.',
        '',
        'Check these points in particular:',
        '- the tab names (خلاصہ / فروخت / نقصان);',
        '- "Leakage" as نقصان;',
        '- "Needs your eye" as توجہ طلب;',
        '- "Owner sync" as مالک سے ہم آہنگی;',
        '- the one-line templates, which must read naturally with the numbers kept LTR.',
        '', '| Key | English | Urdu draft |', '|---|---|---|']
todo += [f'| `{k}` | {cell(en)} | {cell(ur)} |' for k, en, ur in new]
open(os.path.join(ROOT, 'urdu-todo.md'), 'w').write('\n'.join(todo) + '\n')
print(len(S), 'keys,', len(new), 'new')

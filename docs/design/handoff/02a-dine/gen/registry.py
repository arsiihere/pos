FRAMES = []


def frame(stem, device='kiosk', lang='en', group='', state='', title=''):
    def deco(fn):
        FRAMES.append(dict(stem=stem, device=device, lang=lang, group=group, state=state, title=title, fn=fn))
        return fn
    return deco

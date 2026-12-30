"""02q pictures: python3 gen.py -> *.png. Uses packages/ui-kit tokens and fonts. Sample data only."""
import pathlib
from playwright.sync_api import sync_playwright
HERE=pathlib.Path(__file__).parent; KIT=(HERE/'../../../packages/ui-kit').resolve()
L={
'en':dict(dir='ltr',other='اردو',table='Table 7',welcome='Welcome',sub='Order from your phone. No app needed.',name='Your name',opt='optional',ppl='How many are you?',start='See the menu',skip='Skip',
 search='Search the menu',today="Today's special",till='until 9 PM',cats=['Karahi','Handi','BBQ','Naan','Drinks'],water='Water',clean='Clean table',roti='4 roti',add='Add',gone='Finished',video='Video',
 menu='Menu',cart='Cart',our='Our table',viewcart='View cart',items='items',sum_cart='Cart',here='Ali, Sara and 1 more',added='Added by {}',chg='Sara made it 6',sugt='Raita with it?',sugs='Raita · Rs 120',yes='Yes',no='No',
 food='Food',serve1='Everything together',serve2='Drinks first',send='Send to kitchen',live='Sara added 2 naan',
 pt='Send for Table 7?',tot="This order's total",cash='Cash',card='Card',tax='with tax',rule='Once it is in the kitchen, only the staff can remove an item. Once cooking has started, it cannot be cancelled.',go='Yes, send',back='Go back',
 undo='Sending to the kitchen',undob='Undo',sec='You can still change your mind',by='Sent by Ali',
 got='Order received',cook='Cooking',ready='Ready',served='Served',counter='From the counter',round='Order 1 · 8:14 PM · sent by Ali',round2='Order 2 · 8:41 PM · sent by Sara',more='Order again',call='Call the order taker',called='Water: called, 2 min ago',status='Your food',
 bill='Bill',paybycash='Pay by cash',paybycard='Pay by card',askt='How will you pay?',askb='Ask for the bill',prov='Not a tax invoice. The final bill comes from the counter.',pdf='Download PDF',pdfn='Download before you leave. It opens only on our Wi-Fi.',taxl='Tax',who='Added by',split='This is not a split of the bill.',sub2='Food'),
'ur':dict(dir='rtl',other='English',table='ٹیبل 7',welcome='خوش آمدید',sub='اپنے فون سے آرڈر کریں۔ کوئی ایپ نہیں چاہیے۔',name='آپ کا نام',opt='ضروری نہیں',ppl='آپ کتنے لوگ ہیں؟',start='مینو دیکھیں',skip='چھوڑیں',
 search='مینو میں تلاش کریں',today='آج کی خاص ڈش',till='رات 9 بجے تک',cats=['Karahi','Handi','BBQ','Naan','Drinks'],water='پانی',clean='ٹیبل صاف کریں',roti='4 روٹی',add='شامل کریں',gone='ختم',video='ویڈیو',
 menu='مینو',cart='کارٹ',our='ہمارا ٹیبل',viewcart='کارٹ دیکھیں',items='چیزیں',sum_cart='کارٹ',here='Ali، Sara اور 1 اور',added='{} نے ڈالا',chg='Sara نے 6 کر دیے',sugt='ساتھ رائتہ؟',sugs='Raita · Rs 120',yes='ہاں',no='نہیں',
 food='کھانا',serve1='سب ایک ساتھ',serve2='مشروب پہلے',send='کچن میں بھیجیں',live='Sara نے 2 نان ڈالے',
 pt='ٹیبل 7 کے لیے بھیجیں؟',tot='اس آرڈر کا کل',cash='کیش',card='کارڈ',tax='ٹیکس کے ساتھ',rule='کچن میں جانے کے بعد صرف عملہ چیز ہٹا سکتا ہے۔ پکنا شروع ہو گیا تو کینسل نہیں ہو گا۔',go='ہاں، بھیجیں',back='واپس',
 undo='کچن میں بھیج رہے ہیں',undob='واپس لیں',sec='ابھی ارادہ بدل سکتے ہیں',by='Ali نے بھیجا',
 got='آرڈر مل گیا',cook='پک رہا ہے',ready='تیار',served='آ گیا',counter='کاؤنٹر سے آ رہا ہے',round='آرڈر 1 · <bdi>8:14 PM</bdi> · Ali نے بھیجا',round2='آرڈر 2 · <bdi>8:41 PM</bdi> · Sara نے بھیجا',more='اور منگوائیں',call='آرڈر ٹیکر کو بلائیں',called='پانی: بلا لیا، 2 منٹ پہلے',status='آپ کا کھانا',
 bill='بل',paybycash='کیش دیں گے',paybycard='کارڈ سے دیں گے',askt='ادائیگی کیسے کریں گے؟',askb='بل منگوائیں',prov='یہ ٹیکس انوائس نہیں۔ اصل بل کاؤنٹر سے آئے گا۔',pdf='PDF ڈاؤن لوڈ',pdfn='جانے سے پہلے ڈاؤن لوڈ کر لیں۔ یہ صرف ہمارے وائی فائی پر کھلتا ہے۔',taxl='ٹیکس',who='کس نے ڈالا',split='یہ بل کی تقسیم نہیں۔',sub2='کھانا')}
S={
'en':dict(dine='Dine in',all='All floors',mine='Mine',every='Everyone',need='Needs you',seat='Seat a table',held='Held',live='Live',free='Free',seats='4 seats',cooking='Cooking',eating='Eating',ready='Food ready',bill='Bill asked',seated='Seated',you='You',nobody="Nobody's table",take="I'll take it",qro='QR order · 7 items',qrn='QR · {} items',choosing='2 phones choosing',water='Water',done='Done',neword='New QR order · Rs 2,400',paycard='Bill · pays by card · Rs 2,688',clean='Clean it, guests are sitting',toclean='To clean',fd='Food',
 guests='Guests',phones='3 phones',rounds='Orders',addi='Add items',askbill='Bill',more='More',by='QR · by Ali · 8:14 PM',staffr='Bilal · 8:22 PM',ck='Cooking',sv='Served',wrong='Remove an item',total='Total so far',remove='Remove phone',k='Kitchen screen',now='Now',next='Next',later='Later',start='Start',doneb='Done',about='ABOUT 1 KG',wait='waiting',note='“Less spicy”',alg='ALLERGY: nuts',cooks='cooking',tidy='Tidy',give='Give me more',joinl='new lines join at the end',sumy='Bilal · 4 guests · 8:14 PM'),
'ur':dict(dine='ڈائن اِن',all='سب فلور',mine='میری',every='سب کی',need='آپ کی ضرورت',seat='میز پر بٹھائیں',held='رُکے آرڈر',live='لائیو',free='خالی',seats='4 نشستیں',cooking='بن رہا ہے',eating='کھا رہے ہیں',ready='کھانا تیار',bill='بل مانگا',seated='بیٹھے ہیں',you='آپ',nobody='کسی کی میز نہیں',take='میں دیکھتا ہوں',qro='QR آرڈر · 7 چیزیں',qrn='QR · {} چیزیں',choosing='2 فون چن رہے ہیں',water='پانی',done='ہو گیا',neword='نیا QR آرڈر · Rs 2,400',paycard='بل · کارڈ · Rs 2,688',clean='صاف کریں، مہمان بیٹھے ہیں',toclean='صفائی',fd='کھانا',
 guests='مہمان',phones='3 فون',rounds='آرڈر',addi='چیزیں ڈالیں',askbill='بل',more='مزید',by='QR · Ali · 8:14 PM',staffr='Bilal · 8:22 PM',ck='پک رہا ہے',sv='آ گیا',wrong='چیز ہٹائیں',total='اب تک کل',remove='فون ہٹائیں',k='کچن اسکرین',now='ابھی',next='اگلے',later='بعد میں',start='شروع',doneb='ہو گیا',about='تقریباً 1 کلو',wait='انتظار',note='“Less spicy”',alg='الرجی: Nuts',cooks='پک رہا ہے',tidy='ترتیب',give='اور دیں',joinl='نئی چیزیں آخر میں',sumy='<bdi>Bilal</bdi> · 4 مہمان · <bdi>8:14 PM</bdi>')}
CSS=f'''<link rel=stylesheet href="file://{KIT}/tokens.css"><style>
*{{box-sizing:border-box;margin:0}} body{{font-family:var(--font-sans);color:var(--ink);background:#E9DCCB}}
[dir=rtl]{{font-family:"Figtree",var(--font-urdu)}} [dir=rtl] .d{{font-family:"Bricolage Grotesque",var(--font-urdu)}}
[dir=rtl] *{{line-height:1.75}} bdi{{unicode-bidi:isolate}}
.d{{font-family:var(--font-display);font-weight:800;letter-spacing:-.015em}} [dir=rtl] .d{{letter-spacing:0}}
.sheet{{display:flex;gap:28px;padding:28px;width:max-content;direction:ltr}} .ph{{width:390px;height:844px;background:var(--surface);border-radius:38px;overflow:hidden;position:relative;display:flex;flex-direction:column;box-shadow:0 0 0 8px #2B130E,0 20px 50px #2b130e44}}
.r{{display:flex;align-items:center;gap:10px}} .g{{flex:1;min-width:0}} .mu{{color:var(--ink-muted)}} .b{{font-weight:700}} .s{{font-size:14px}} .xs{{font-size:13px}}
.hd{{background:var(--chrome);color:var(--on-chrome);padding:16px 18px 14px;display:flex;align-items:center;gap:12px}} .hd .t{{font-size:25px}} .lang{{margin-inline-start:auto;border:1px solid #ffffff55;border-radius:99px;padding:5px 14px;font-size:14px;font-weight:700}}
.bd{{flex:1;overflow:hidden;padding:14px 16px;display:flex;flex-direction:column;gap:12px}} .c{{background:#fff;border:1px solid var(--line);border-radius:18px;padding:12px 14px}}
.bt{{background:var(--action);color:var(--on-action);border-radius:18px;padding:0 18px;min-height:56px;display:flex;align-items:center;justify-content:center;gap:10px;font-weight:800;font-size:18px;box-shadow:0 3px 0 var(--action-edge)}} .bt.o{{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--control-edge)}}
.chip{{border:1px solid var(--control-edge);background:#fff;border-radius:99px;padding:0 14px;min-height:44px;display:inline-flex;align-items:center;gap:7px;font-weight:700;font-size:15px;white-space:nowrap}} .chip.on{{background:var(--chrome);color:var(--on-chrome);border-color:var(--chrome)}}
.tab{{display:flex;background:#fff;border-top:1px solid var(--line);padding:6px 10px 16px}} .tab div{{flex:1;text-align:center;font-size:14px;font-weight:700;color:var(--ink-muted);padding:8px 0;border-radius:14px}} .tab .on{{color:var(--accent);background:var(--accent-tint)}}
.img{{border-radius:14px;overflow:hidden;display:block;position:relative}} .stp{{display:flex;align-items:center;gap:0;border:1.5px solid var(--control-edge);border-radius:99px;font-weight:800;background:#fff}} .stp span{{width:38px;height:40px;display:grid;place-items:center;font-size:18px;line-height:1}}
.pill{{border-radius:99px;padding:3px 12px;font-weight:700;font-size:14px;white-space:nowrap}} .ok{{background:var(--ok-tint);color:var(--ok)}} .wa{{background:var(--warn-tint);color:var(--warn)}} .nf{{background:var(--info-tint);color:var(--info)}} .nu{{background:var(--surface-sunken);color:var(--ink-muted)}}
.scr{{position:absolute;inset:0;background:var(--scrim);display:flex;flex-direction:column;justify-content:flex-end}} .pop{{background:var(--surface);border-radius:28px 28px 0 0;padding:20px 18px 26px;display:flex;flex-direction:column;gap:12px}}
.av{{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:800;color:#fff;line-height:1!important}}
.tb{{width:1280px;height:800px;background:var(--surface);display:flex;flex-direction:column}} .tile{{background:#fff;border:1px solid var(--line);border-inline-start:8px solid var(--st-free);border-radius:14px;padding:10px 12px;display:flex;flex-direction:column;gap:3px;min-height:150px}} .tile .n{{font-size:24px}} .grid{{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}}
.qr{{background:var(--chrome);color:#fff;border-radius:8px;padding:1px 9px;font-weight:800;font-size:13px;letter-spacing:.04em;line-height:1.6!important}}
</style>'''
def dish(kind,w,h,extra=''):
    col={'karahi':('#7A2A12','#D9541E','#F2B33D'),'handi':('#5B2C16','#B8612A','#EED9A8'),'naan':('#EBD3A6','#D9A75A','#A8682A'),'raita':('#E9EDE4','#FFFFFF','#8DB36B'),'coke':('#D9C7B4','#3A1A10','#8C4A2A')}[kind]
    if kind=='naan': g=f'<ellipse cx="50" cy="52" rx="34" ry="24" fill="{col[1]}"/><ellipse cx="50" cy="49" rx="32" ry="21" fill="{col[0]}"/>'+''.join(f'<ellipse cx="{x}" cy="{y}" rx="5" ry="3" fill="{col[2]}" opacity=".6"/>' for x,y in((36,44),(52,40),(63,50),(45,57),(30,53)))
    elif kind=='coke': g=f'<path d="M36 22h28l-4 58H40z" fill="{col[1]}"/><path d="M36 22h28l-1 12H37z" fill="{col[2]}"/><circle cx="45" cy="45" r="4" fill="#fff" opacity=".35"/><circle cx="54" cy="56" r="3" fill="#fff" opacity=".35"/>'
    else: g=f'<circle cx="50" cy="50" r="38" fill="#2B2320"/><circle cx="50" cy="50" r="33" fill="{col[1]}"/>'+''.join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{col[0]}" opacity=".75"/>' for x,y,r in((38,42,8),(58,38,7),(62,58,9),(42,62,8)))+''.join(f'<circle cx="{x}" cy="{y}" r="3.4" fill="{col[2]}"/>' for x,y in((48,48),(66,46),(34,54),(53,68)))
    return f'<div class=img style="width:{w};height:{h}px"><svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" style="background:#EAD8C0">{g}</svg>{extra}</div>'
def av(n,c): return f'<span class=av style="background:{c}">{n}</span>'
A,B2,C3=av('A','#6D46D9'),av('S','#198754'),av('3','#2563C9')
def phone(t,body,tab=None,cart=True):
    tabs='' if tab is None else '<div class=tab>'+''.join(f'<div class="{"on" if i==tab else ""}">{x}</div>' for i,x in enumerate((t['menu'],t['cart']+(' · 7' if cart else ''),t['our'])))+'</div>'
    return f'<div class=ph dir={t["dir"]}><div class=hd><span class="t d">{t["table"]}</span><span class=lang>{t["other"]}</span></div>{body}{tabs}</div>'
def m(n): return f'<bdi>Rs {n:,}</bdi>'
def welcome(t):
    return phone(t,f'''<div class=bd style="gap:18px;padding:26px 20px"><div>{dish('karahi','100%',190)}</div><div><div class=d style="font-size:32px">{t['welcome']}</div><div class=mu style="font-size:17px">{t['sub']}</div></div>
<div><div class="r b">{t['name']} <span class="mu s" style="font-weight:500">{t['opt']}</span></div><div class=c style="margin-top:6px;font-size:19px;font-weight:700;border:2px solid var(--accent)">Ali</div></div>
<div><div class="r b">{t['ppl']} <span class="mu s" style="font-weight:500">{t['opt']}</span></div><div class=r style="margin-top:8px;gap:8px">{''.join(f'<span class="chip {"on" if x=="4" else ""}" style="flex:1;justify-content:center;padding:0"><bdi>{x}</bdi></span>' for x in ("1","2","3","4","5","6+"))}</div></div>
<div class=g></div><div class=bt>{t['start']}</div><div class="b mu" style="text-align:center">{t['skip']}</div></div>''')
def card(t,k,n,p,x='',gone=False):
    return f'''<div class=c style="padding:8px;{'opacity:.55' if gone else ''}">{dish(k,'100%',104 if t['dir']=='ltr' else 78,x)}<div class=b style="margin-top:7px;font-size:16px"><bdi>{n}</bdi></div><div class=r style="margin-top:4px"><span class="g b" style="color:var(--accent)">{m(p)}</span>{f'<span class="pill nu">{t["gone"]}</span>' if gone else '<span style="width:38px;height:38px;border-radius:50%;background:var(--action);display:grid;place-items:center;font-weight:800;font-size:22px;line-height:1">+</span>'}</div></div>'''
def menu(t):
    v=f'<span class="pill" style="position:absolute;bottom:7px;inset-inline-start:7px;background:#2B130Ed9;color:#fff">▶ {t["video"]}</span>'
    return phone(t,f'''<div class=bd style="gap:11px"><div class=r style="gap:8px;overflow:hidden"><span class=chip>💧 {t['water']}</span><span class=chip>🫓 {t['roti']}</span><span class=chip>🧽 {t['clean']}</span></div>
<div class=c style="padding:0;overflow:hidden;background:var(--chrome);color:var(--on-chrome);border:0"><div class=r style="gap:12px;padding:10px 12px">{dish('handi','86px',78)}<div class=g><div class="s b" style="color:var(--action)">{t['today']} · {t['till']}</div><div class=b style="font-size:19px"><bdi>Mutton handi</bdi></div><div>{m(1600)}</div></div></div></div>
<div class=r style="gap:7px;overflow:hidden">{''.join(f'<span class="chip {"on" if i==0 else ""}"><bdi>{c}</bdi></span>' for i,c in enumerate(t['cats']))}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">{card(t,'karahi','Chicken karahi',2160,v)}{card(t,'karahi','Mutton karahi',3400)}{card(t,'naan','Naan',40)}{card(t,'raita','Raita',120,gone=False)}</div></div>
<div style="padding:0 16px 10px;position:absolute;bottom:68px;inset-inline:0"><div class=bt style="justify-content:space-between"><span>{t['viewcart']}</span><span>7 {t['items']} · {m(2400)}</span></div></div>''',0)
def cline(t,k,n,q,p,by,a,x=''):
    return f'''<div class="c r" style="gap:12px">{dish(k,'62px',62)}<div class=g><div class=b style="font-size:17px"><bdi>{n}</bdi></div><div class="r s mu" style="gap:6px">{a}<span>{t['added'].format(f'<bdi>{by}</bdi>')}{x}</span></div><div class=b>{m(p)}</div></div><div class=stp><span>−</span><span>{q}</span><span>+</span></div></div>'''
def cart(t):
    return phone(t,f'''<div class=bd><div class=r><span class=d style="font-size:24px">{t['sum_cart']}</span><span class=g></span>{A}{B2}{C3}</div>
<div class="r s b" style="background:var(--ok-tint);color:var(--ok);border-radius:12px;padding:8px 12px">● {t['live']}</div>
{cline(t,'karahi','Chicken karahi',1,2160,'Ali',A)}{cline(t,'naan','Naan',6,240,'Sara',B2)}
<div class=c style="background:var(--warn-tint);border-color:#F3CFA5"><div class=r style="gap:12px">{dish('raita','54px',54)}<div class=g><div class=b style="font-size:17px">{t['sugt']}</div><div class="s mu"><bdi>{t['sugs']}</bdi></div></div><span class=chip>{t['no']}</span><span class="chip on">{t['yes']}</span></div></div>
<div class=r style="gap:8px"><span class="chip on" style="flex:1;justify-content:center;padding:0 6px">{t['serve1']}</span><span class=chip style="flex:1;justify-content:center;padding:0 6px">{t['serve2']}</span></div>
<div class=g></div><div class="r b" style="font-size:18px"><span class=g>{t['food']}</span>{m(2400)}</div><div class=bt>{t['send']}</div></div>''',1)
def popup(t):
    ln=lambda q,n,a,p:f'<div class=r style="font-size:17px"><b style="color:var(--accent);min-width:34px"><bdi>{q} ×</bdi></b><span class="g b"><bdi>{n}</bdi></span>{a}<span class=b>{m(p)}</span></div>'
    b=cart(t); i=b.rindex('</div>')
    return b[:i]+f'''<div class=scr><div class=pop><div class=d style="font-size:25px">{t['pt']}</div>{ln(1,'Chicken karahi',A,2160)}{ln(6,'Naan',B2,240)}
<div class=c><div class=r><span class="g b">{t['tot']}</span><span class="s mu">{t['tax']}</span></div><div class=r style="margin-top:6px"><span class=g>{t['cash']}</span><b style="font-size:21px">{m(2592)}</b></div><div class=r><span class=g>{t['card']}</span><b style="font-size:21px">{m(2520)}</b></div></div>
<div class=c style="background:var(--warn-tint);border-color:#F3CFA5;color:var(--warn);font-weight:600;font-size:16px">{t['rule']}</div><div class=bt>{t['go']}</div><div class="bt o">{t['back']}</div></div></div></div>'''
def undo(t):
    return phone(t,f'''<div class=bd style="align-items:center;justify-content:center;text-align:center;gap:20px;padding:24px"><svg width=190 height=190 viewBox="0 0 100 100"><circle cx=50 cy=50 r=43 fill="none" stroke="#ECDFCF" stroke-width=8 /><circle cx=50 cy=50 r=43 fill="none" stroke="#F4A321" stroke-width=8 stroke-linecap=round stroke-dasharray="190 300" transform="rotate(-90 50 50)"/><text x=50 y=63 text-anchor=middle font-size=38 font-weight=800 font-family="Bricolage Grotesque" fill="#2B130E">4</text></svg>
<div><div class=d style="font-size:27px">{t['undo']}</div><div class=mu style="font-size:17px">{t['sec']}</div><div class=mu style="margin-top:4px">{t['by']}</div></div><div class="bt o" style="width:100%">↶&nbsp; {t['undob']}</div></div>''',1)
def status(t):
    ln=lambda q,n,c,x:f'<div class=r style="padding:9px 0;border-top:1px solid var(--line);font-size:17px"><b style="color:var(--accent);min-width:34px"><bdi>{q} ×</bdi></b><span class="g b"><bdi>{n}</bdi></span><span class="pill {c}">{x}</span></div>'
    return phone(t,f'''<div class=bd><div class=d style="font-size:24px">{t['status']}</div><div class=c><div class="s mu">{t['round2']}</div>{ln(4,'Naan','nu',t['got'])}</div><div class=c><div class="s mu">{t['round']}</div>{ln(1,'Chicken karahi','wa',t['cook'])}{ln(6,'Naan','ok',t['served'])}</div>
<div class="c r nf" style="border-color:#C9DBF7">💧 <span class=b>{t['called']}</span></div><div class=g></div><div class=bt>{t['more']}</div><div class=r><div class="bt o g" style="font-size:16px;padding:0 8px">{t['call']}</div><div class="bt o" style="font-size:16px">{t['bill']}</div></div></div>''',2,False)
def bill(t):
    ln=lambda q,n,p:f'<div class=r style="font-size:17px"><b style="color:var(--accent);min-width:38px"><bdi>{q} ×</bdi></b><span class=g><bdi>{n}</bdi></span><b>{m(p)}</b></div>'
    return phone(t,f'''<div class=bd style="gap:{12 if t['dir']=='ltr' else 7}px;padding-top:{14 if t['dir']=='ltr' else 4}px"><div class=d style="font-size:24px">{t['bill']}</div><div class=c style="display:flex;flex-direction:column;gap:7px">{ln(1,'Chicken karahi',2160)}{ln(10,'Naan',400)}<div class=r style="border-top:1px solid var(--line);padding-top:7px"><span class="g mu">{t['sub2']}</span><b>{m(2560)}</b></div></div>
<div class=r style="align-items:stretch"><div class="c g" style="border:2px solid var(--line)"><div class=mu>{t['cash']}</div><div class=d style="font-size:25px">{m(2765)}</div><div class="s mu">{t['taxl']} <bdi>8%</bdi></div></div><div class="c g" style="border:2.5px solid var(--accent);background:var(--accent-tint)"><div class=mu>{t['card']} ✓</div><div class=d style="font-size:25px">{m(2688)}</div><div class="s mu">{t['taxl']} <bdi>5%</bdi></div></div></div>
<div class="c s"><div class=b style="margin-bottom:4px">{t['who']}</div><div class=r>{A}<span class=g><bdi>Ali</bdi></span><b>{m(2160)}</b></div><div class=r style="margin-top:5px">{B2}<span class=g><bdi>Sara</bdi></span><b>{m(400)}</b></div><div class=mu style="margin-top:5px">{t['split']}</div></div>
<div class="s mu">{t['prov']}</div><div class=g></div><div class="bt">{t['askb']}</div><div class="bt o" style="min-height:48px">↓ {t['pdf']}</div><div class="xs mu" style="text-align:center">{t['pdfn']}</div></div>''',2,False)
def tile(s,n,g,st,col,big,foot,qr='',hl='',call=''):
    return f'''<div class=tile style="border-inline-start-color:{col};{hl}"><div class=r><span class="n d g">{n}</span>{qr}<span class="mu b s">{g}</span></div><div class="b s" style="color:{col}">{st}</div><div class=b style="font-size:18px">{big}</div>{call}<div class=g></div><div class="b s" style="color:var(--accent)">{foot}</div></div>'''
Q='<span class=qr>QR</span>'
def bar(s,now='8:15 PM'): return f'<div class=r style="background:var(--chrome);color:var(--on-chrome);height:72px;padding:0 20px;gap:14px"><span class=d style="font-size:24px">{s["dine"]}</span><span class=g></span><span class=pill style="background:#ffffff22">● {s["live"]}</span><b style="font-size:19px"><bdi>{now}</bdi></b><span class=pill style="background:#ffffff22;font-size:17px;padding:8px 18px">Bilal</span></div>'
def floor(s,d):
    nd=lambda t,c,a,b,btn='':f'<div class="c r" style="border-inline-start:7px solid {c};gap:12px;padding:10px 12px"><span class=d style="background:var(--action);border-radius:12px;padding:6px 12px;font-size:20px">{t}</span><div class=g><div class=b style="color:{c};font-size:16px">{a}</div><div class="s mu">{b}</div></div>{btn}</div>'
    dn=f'<span class=chip style="min-height:42px">{s["done"]}</span>'; tk=f'<span class="chip on" style="min-height:42px">{s["take"]}</span>'
    return f'''<div class=tb dir={d}>{bar(s)}<div class=r style="padding:12px 18px;gap:10px;border-bottom:1px solid var(--line)"><span class="chip on">{s['all']} 19</span><span class=chip>Ground 8</span><span class=chip>Family Hall 5</span><span class=chip>Rooftop 6</span><span class=g></span><span class="chip on">{s['mine']}</span><span class=chip>{s['every']}</span></div>
<div class=r style="flex:1;align-items:stretch;gap:0;min-height:0"><div class=g style="padding:16px 18px"><div class=d style="font-size:20px;margin-bottom:10px">Ground</div><div class=grid>
{tile(s,'T7','4','●&nbsp;'+s['cooking'],'#6D46D9',s['qro'],s['you']+' · <bdi>8:14</bdi>',Q,'box-shadow:0 0 0 3px #F4A321')}
{tile(s,'T8','',s['free'],'#B9A595',s['choosing'],s['seats'],Q)}
{tile(s,'T9','2','●&nbsp;'+s['cooking'],'#6D46D9',s['qrn'].format(3),s['nobody'],Q,'box-shadow:0 0 0 3px #C8262E')}
{tile(s,'T10','6',s['eating'],'#198754','<bdi>24 min</bdi>' if d=='ltr' else '24 منٹ',s['you'],'','',f'<span class="pill nf" style="align-self:flex-start">💧 {s["water"]}</span>')}
{tile(s,'T11','4',s['bill'],'#C8262E','<bdi>Rs 2,688</bdi>',s['you'],Q)}{tile(s,'T12','',s['toclean'],'#9A8B80',s['choosing'],s['you'],Q)}
{tile(s,'T13','',s['free'],'#B9A595',s['seats'],'')}{tile(s,'T14','3',s['ready'],'#198754','2',s['you'])}</div></div>
<div style="width:430px;border-inline-start:1px solid var(--line);background:var(--surface-soft);padding:16px;display:flex;flex-direction:column;gap:10px"><div class="r d" style="font-size:22px">{s['need']} <span class="pill" style="background:var(--danger-tint);color:var(--danger)">5</span></div>
{nd('T9','#C8262E',s['nobody'],s['qrn'].format(3),tk)}{nd('T7','#6D46D9',s['neword'],'Ali · <bdi>8:14 PM</bdi>')}{nd('T10','#2563C9',s['water'],'<bdi>8:13 PM</bdi>',dn)}{nd('T11','#C8262E',s['paycard'],'<bdi>8:12 PM</bdi>')}{nd('T12','#7a6a5e',s['clean'],'<bdi>8:15 PM</bdi>')}
<div class=g></div><div class=bt>+ {s['seat']}</div></div></div></div>'''
def sheet(s,d):
    ln=lambda q,n,c,x,p:f'<div class=r style="padding:10px 0;border-top:1px solid var(--line);font-size:18px"><b style="color:var(--accent);min-width:40px"><bdi>{q} ×</bdi></b><span class="g b"><bdi>{n}</bdi></span><span class="pill {c}">{x}</span><b style="min-width:90px;text-align:end">{m(p)}</b></div>'
    gu=lambda a,n:f'<div class=r style="padding:7px 0;font-size:18px">{a}<b class=g><bdi>{n}</bdi></b><span class="chip" style="min-height:40px">{s["remove"]}</span></div>'
    return f'''<div class=tb dir={d}>{bar(s,'8:24 PM')}<div class=r style="flex:1;align-items:stretch;gap:20px;padding:20px;min-height:0"><div class=g style="display:flex;flex-direction:column;gap:14px"><div class=r><span class=d style="font-size:36px">T7</span>{Q}<span class=mu style="font-size:18px">{s['sumy']}</span></div>
<div class=c style="padding:14px 18px"><div class=r><span class=qr>QR</span><b style="font-size:17px">{s['by'].replace('QR · ','')}</b></div><div style="height:8px"></div>{ln(1,'Chicken karahi','wa',s['ck'],2160)}{ln(6,'Naan','ok',s['sv'],240)}</div><div class=c style="padding:14px 18px"><b style="font-size:17px">{s['staffr']}</b><div style="height:8px"></div>{ln(1,'Raita','ok',s['sv'],120)}</div>
<div class=g></div><div class="r d" style="font-size:24px"><span class=g>{s['total']}</span>{m(2520)}</div><div class=r><div class="bt g">+ {s['addi']}</div><div class="bt o" style="min-width:150px">{s['askbill']}</div><div class="bt o" style="min-width:190px">{s['wrong']}</div></div></div>
<div class=c style="width:390px;padding:18px"><div class="r d" style="font-size:22px"><span class=g>{s['guests']}</span><span class="pill nf">{s['phones']}</span></div><div style="height:8px"></div>{gu(A,'Ali')}{gu(B2,'Sara')}{gu(C3,'Guest 3')}</div></div></div>'''
def kds(s,d):
    def cd(t,q,n,x,time,sub,btn,qr=True):
        return f'''<div style="background:#1C1210;border:1px solid #33231E;border-radius:24px;padding:18px;display:flex;flex-direction:column;gap:9px;min-height:470px"><div class=r><span class=d style="font-size:36px">{t}</span>{'<span class=qr style="background:#F4A321;color:#3A0E07;font-size:17px;padding:2px 12px">QR</span>' if qr else ''}<span class=g></span><div style="text-align:center;border:3px solid #3E2B24;border-radius:50%;width:66px;height:66px;display:flex;flex-direction:column;justify-content:center"><b style="font-size:16px;line-height:1.1"><bdi>{time}</bdi></b><span style="font-size:11px;color:#A88D80;line-height:1.3">{sub}</span></div></div><div class=b style="font-size:26px"><span style="color:#F4A321"><bdi>{q}</bdi></span> <bdi>{n}</bdi></div>{x}<div class=g></div>{btn}</div>'''
    st=f'<div style="border:2px solid #A86E14;background:#3A2610;color:#FFC45E;border-radius:18px;min-height:66px;display:grid;place-items:center;font-weight:800;font-size:22px">▷ {s["start"]}</div>'
    dn=f'<div style="background:#42D392;color:#062014;border-radius:18px;min-height:66px;display:grid;place-items:center;font-weight:800;font-size:22px">✓ {s["doneb"]}</div>'
    note=lambda x,c='#33200C',k='#FFB877':f'<div style="background:{c};color:{k};border-radius:12px;padding:8px 14px;font-weight:700;font-size:19px;align-self:flex-start"><bdi>{x}</bdi></div>'
    return f'''<div class=tb data-theme=dark dir={d} style="background:#120A08;color:#FFF3E8"><div class=r style="background:#4a0d09;height:88px;padding:0 26px"><div class=g><div class=d style="font-size:32px;line-height:1.2"><bdi>Karahi</bdi></div><div style="color:#D2B9AC;line-height:1.4">{s['k']}</div></div><span class=pill style="background:#ffffff22;font-size:17px">● {s['live']}</span></div>
<div class=r style="padding:16px 26px 0;font-size:21px"><b>{s['now']}</b><span class=pill style="background:#2E201B">3</span></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:14px 26px">
{cd('T7','1 ×','Chicken karahi',note(s['note']),'6:20',s['cooks'],dn)}{cd('T9',s['about'],'Mutton karahi',note('⚠ '+s['alg'],'#3A1412','#FF9A96'),'0:00',s['wait'],st)}{cd('T14','2 ×','Chicken karahi','','0:00',s['wait'],st,False)}</div></div>'''
def main():
    with sync_playwright() as p:
        b=p.chromium.launch(); pg=b.new_page(viewport=dict(width=1800,height=950),device_scale_factor=1.5)
        def shot(name,html):
            f=HERE/'_t.html'; f.write_text(f'<!doctype html><meta charset=utf-8>{CSS}<body>{html}'); pg.goto(f.as_uri()); pg.evaluate('document.fonts.ready')
            over=pg.evaluate("[...document.querySelectorAll('.bd,.tile,.pop')].filter(e=>e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1).map(e=>e.className+' '+e.scrollHeight+'/'+e.clientHeight+' '+e.innerText.slice(0,30))")
            if over: print(name,over)
            pg.locator('body>*').first.screenshot(path=str(HERE/name)); f.unlink()
        for l in L:
            t,s,d=L[l],S[l],L[l]['dir']
            shot(f'1-guest-start-order-{l}.png','<div class=sheet>'+welcome(t)+menu(t)+cart(t)+popup(t)+'</div>')
            shot(f'2-guest-after-send-{l}.png','<div class=sheet>'+undo(t)+status(t)+bill(t)+'</div>')
            shot(f'3-tablet-floor-{l}.png',floor(s,d)); shot(f'4-tablet-table-{l}.png',sheet(s,d)); shot(f'5-kitchen-{l}.png',kds(s,d))
        b.close()
main()

# EXPERIMENT (lane-05/formula-redteam): reads mc.ts's JSON lines. usage: python3 analyse.py <cmd> file…
#   cmd: families | types | breaks | calib | flips | all
import sys, json, math, collections
T = {'d': 'dine-in', 't': 'takeaway', 'tp': 'takeaway + pickup time', 'x': 'delivery', 'xp': 'delivery + rider time'}
def load(files):
    D = collections.defaultdict(dict); crash = []
    for f in files:
        for ln in open(f):
            try: r = json.loads(ln)
            except ValueError: continue
            if 'crash' in r: crash.append((r['f'], r['p'], r['seed'], r['crash'])); continue
            D[(r['f'], r['p'])][r['seed']] = r
    return D, crash
def mean(x): return sum(x) / len(x) if x else 0.0
def ci(x):
    n = len(x)
    if n < 2: return 0.0
    m = mean(x); return 1.96 * math.sqrt(sum((v - m) ** 2 for v in x) / (n - 1) / n)
def pct(x, p):
    if not x: return 0.0
    s = sorted(x); return s[min(len(s) - 1, max(0, math.ceil(p / 100 * len(s)) - 1))]
def typ(o): return o[0]
ORDER = ['OFF', 'F0', 'F1', 'F2', 'F2bal', 'F3', 'A10', 'A20', 'A60', 'A20bal']
def pols(D, f): 
    ps = {p for (ff, p) in D if ff == f}
    return [p for p in ORDER if p in ps] + sorted(ps - set(ORDER))
def fams(D): return sorted({f for (f, _) in D}, key=lambda x: (int(''.join(c for c in x.split(' ')[0] if c.isdigit())), x))
def daystat(r):
    o = r['o']; late = [x[1] for x in o]
    return dict(broken=sum(1 for x in late if x > 0), late=sum(late), maxlate=max(late), early=mean([x[2] for x in o]), quote=mean([x[3] for x in o]), worst=max(x[3] for x in o), past=r['ph'], pastmax=r['phm'], qi=r['qi'], al=r['al'], rf=r['rf'], fs=r['fs'], ca=r['ca'], wait=max([x[4] for x in o if len(x[0]) == 1] or [0]), fwait=max([x[5] for x in o if len(x[0]) == 1] or [0]), flips=sum(x[8] for x in o), jumps=sum(x[9] for x in o), rev=sum(x[10] for x in o), n=len(o))
def newbroken(a, off): return sum(1 for x, y in zip(a['o'], off['o']) if x[1] > 0 and y[1] == 0)
def families(D):
    print('| family | policy | days | broken/day (95 %) | new vs OFF/day | late min/day (95 %) | late p90 day | worst late | quote avg | past hold/day | queued idle | pushes ok / refused | caused late | max wait |')
    print('|' + '---|' * 14)
    for f in fams(D):
        off = D.get((f, 'OFF'), {})
        for p in pols(D, f):
            R = D[(f, p)]; S = [daystat(r) for r in R.values()]
            nb = [newbroken(R[s], off[s]) for s in R if s in off]
            al = sum(s['al'] for s in S)
            print(f"| {f} | {p} | {len(S)} | {mean([s['broken'] for s in S]):.2f} ± {ci([s['broken'] for s in S]):.2f} | {mean(nb):.2f} | {mean([s['late'] for s in S]):.1f} ± {ci([s['late'] for s in S]):.1f} | {pct([s['late'] for s in S], 90):.0f} | {max(s['maxlate'] for s in S):.1f} | {mean([s['quote'] for s in S]):.1f} | {mean([s['past'] for s in S]):.1f} | {mean([s['qi'] for s in S]):.1f} | {al / len(S):.2f} / {mean([s['rf'] for s in S]):.1f} | {100 * sum(s['ca'] for s in S) / al if al else 0:.0f} % | {max(s['wait'] for s in S):.0f} |")
def paired(D, a, b, key, f):
    A, B = D.get((f, a), {}), D.get((f, b), {})
    x = [daystat(A[s])[key] - daystat(B[s])[key] for s in A if s in B]
    return mean(x), ci(x), len(x)
def verdict(D):
    print('| family | best fixed | A10 Δbroken | A20 Δbroken | A60 Δbroken | A10 Δlate min | A20 Δlate min | A60 Δlate min |'); print('|' + '---|' * 8)
    for f in fams(D):
        if (f, 'F2') not in D or (f, 'A60') not in D: continue
        best = min(['F1', 'F2'], key=lambda p: (mean([daystat(r)['broken'] for r in D[(f, p)].values()]), mean([daystat(r)['late'] for r in D[(f, p)].values()])))
        c = []
        for k in ('broken', 'late'):
            for a in ('A10', 'A20', 'A60'):
                m, e, _ = paired(D, a, best, k, f); c.append(('**' if m - e > 0 else '') + f'{m:+.2f} ± {e:.2f}' + ('**' if m - e > 0 else ''))
        print(f'| {f} | {best} | ' + ' | '.join(c) + ' |')
def types(D, sel=None):
    for t in ['d', 't', 'tp', 'x', 'xp']:
        print(f'\n**{T[t]}**\n'); print('| policy | orders | broken % | late avg | late p90 | late p99 | late max | early avg | quote avg | quote worst | past hold min/order | max wait | flips/1000 |' + (' rider waits avg / p90 |' if t == 'xp' else '')); print('|' + '---|' * (14 if t == 'xp' else 13))
        ps = [p for p in ORDER if any(pp == p for (_, pp) in D)]
        for p in ps:
            O = []; ph = 0
            for (f, pp), R in D.items():
                if pp != p or (sel and f not in sel): continue
                for r in R.values():
                    for o in r['o']:
                        if o[0] == t: O.append(o)
            if not O: continue
            L = [o[1] for o in O]
            print(f"| {p} | {len(O)} | {100 * mean([x > 0 for x in L]):.1f} | {mean(L):.2f} | {pct(L, 90):.1f} | {pct(L, 99):.1f} | {max(L):.1f} | {mean([o[2] for o in O]):.2f} | {mean([o[3] for o in O]):.1f} | {max(o[3] for o in O):.0f} | {mean([o[11] for o in O]):.2f} | {max(o[4] for o in O):.0f} | {1000 * mean([o[8] for o in O]):.1f} |" + (f" {mean([o[6] for o in O]):.2f} / {pct([o[6] for o in O], 90):.1f} |" if t == 'xp' else ''))
def calib(D, pol='A20'):
    B = [0, .25, .5, 1, 1.5, 2, 3, 99]
    print('| family | s left after the push | pushes | pushed order really late |'); print('|' + '---|' * 4)
    for f in fams(D):
        M = [m for r in D.get((f, pol), {}).values() for m in r['mv']]
        for a, b in zip(B, B[1:]):
            x = [m for m in M if a < m[2] <= b]
            if len(x) >= 20: print(f'| {f} | {a}–{b} | {len(x)} | {100 * mean([m[5] > 0 for m in x]):.0f} % |')
if __name__ == '__main__':
    D, crash = load(sys.argv[2:]); c = sys.argv[1]
    if c in ('families', 'all'): families(D)
    if c in ('verdict', 'all'): print(); verdict(D)
    if c in ('types', 'all'): types(D)
    if c in ('calib', 'all'): print(); calib(D)
    print('\ncrashes', len(crash), crash[:5], 'NaN', sum(r['nan'] for R in D.values() for r in R.values()))

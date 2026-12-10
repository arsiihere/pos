# EXPERIMENT: the orders an adaptive policy broke that OFF and both fixed reserves kept, worst first (from mc.ts lines).
import sys, json, collections
D = collections.defaultdict(dict)
for f in sys.argv[1:]:
    for ln in open(f):
        r = json.loads(ln)
        if 'crash' not in r: D[(r['f'], r['seed'])][r['p']] = r
out = []
for (f, s), R in D.items():
    if 'OFF' not in R or 'F2' not in R: continue
    for p in R:
        if not p.startswith('A'): continue
        for i, o in enumerate(R[p]['o']):
            if o[1] > 0 and o[7] > 0 and R['OFF']['o'][i][1] == 0 and R['F2']['o'][i][1] == 0: out.append((o[1], f, s, p, i, o[0], o[7], sum(1 for x in R[p]['o'] if x[1] > 0), sum(1 for x in R['F2']['o'] if x[1] > 0), sum(1 for x in R['OFF']['o'] if x[1] > 0)))
out.sort(reverse=True)
by = collections.Counter()
for x in out:
    by[x[1]] += 1
    if by[x[1]] <= 4: print(x)
print(by)

# 02q visit rules, model of spec v0.9 §3.2. Not product code; the build turns its checks into a property test (plan task 7).
# python3 02q_visit_model.py ask 9 200000   -> no failure;   python3 02q_visit_model.py noask 8 0   -> shows why V-1a asks
# model of the simplified visit rules (spec v0.9). parties: A(phones 0,1) B(phone 2) C(no phone)
import sys,random,time
PP=(0,0,1); F=frozenset
# state: (tab,sit,seat,bills,vis,ph,paused)
# tab[t]=sid|-1 ; sit[t]=frozenset ; seat={sid:(open?,party)} ; bills=[(truth,links{(sid,p)},open,everclosed,sid)]
# vis=[(kind,t,sid,p,cart(tuple owner phone),pend(tuple)|None)] kind C S E ; ph=[(tokens tuple(vid),seen frozenset)]
class S:
    __slots__=('tab','sit','seat','bills','vis','ph','paused','ns')
    def cp(s):
        n=S(); n.tab=s.tab[:];n.sit=s.sit[:];n.seat=dict(s.seat);n.bills=s.bills[:];n.vis=s.vis[:];n.ph=s.ph[:];n.paused=s.paused[:];n.ns=s.ns;return n
    def key(s): return (tuple(s.tab),tuple(s.sit),tuple(sorted(s.seat.items())),tuple(s.bills),tuple(s.vis),tuple(s.ph),tuple(s.paused))
def init():
    s=S(); s.tab=[-1,-1];s.sit=[F(),F()];s.seat={};s.bills=[];s.vis=[];s.ph=[((),F())]*3;s.paused=[0,0];s.ns=0;return s
class Bad(Exception): pass
def tables(s,sid): return [t for t in (0,1) if s.tab[t]==sid]
def group(s,sid):
    g=F()
    for t in tables(s,sid): g|=s.sit[t]
    return g
def cur(s,sid):
    o=[i for i,b in enumerate(s.bills) if b[2] and b[4]==sid]
    return o[-1] if o else None
def choosing(s,t):
    for i,v in enumerate(s.vis):
        if v[0]=='C' and v[1]==t: return i
def attached(s,sid):
    for i,v in enumerate(s.vis):
        if v[0]=='S' and v[2]==sid: return i
def visible(s,v): return [i for i,b in enumerate(s.bills) if v[2]>=0 and (v[2],v[3]) in b[1]]
def end(s,i):
    v=s.vis[i]; s.vis[i]=('E',)+v[1:]
def fresh(s,sid): # a new phone may join this seating's visit
    o,p=s.seat[sid]; c=cur(s,sid); return o and (c is None or (not s.bills[c][3])) and not (c is None and any((sid,p) in b[1] for b in s.bills))
def cansend(s,v):
    if v[0]=='C': return s.tab[v[1]]<0 and not s.paused[v[1]]
    if v[0]!='S': return False
    o,p=s.seat[v[2]]
    if not o or any(s.paused[t] for t in tables(s,v[2])): return False
    mine=visible(s,v); c=cur(s,v[2])
    if c is not None: return c in mine
    return not mine
def ismem(s,ph,i): return s.ph[ph][0] and s.ph[ph][0][-1]==i
def order(s,sid,truth):
    c=cur(s,sid)
    if c is None: s.bills.append((truth,F({(sid,s.seat[sid][1])}),True,False,sid))
def upd_seen(s):
    for k,(tk,seen) in enumerate(s.ph):
        if tk:
            v=s.vis[tk[-1]]; vb=visible(s,v)
            for tid in tk:
                for b in visible(s,s.vis[tid]):
                    if PP[k] not in s.bills[b][0]: raise Bad('phone %d sees foreign bill %d'%(k,b))
            if vb and not F(vb)<=seen: s.ph[k]=(tk,seen|F(vb))
    for k,(tk,seen) in enumerate(s.ph):
        r=set(b for tid in tk for b in visible(s,s.vis[tid]))
        if not seen<=r: raise Bad('phone %d lost its bill'%k)
def leave_choosing(s,k):
    # K-2(a): a phone scanning elsewhere leaves its CHOOSING visit; own lines come along (also from an ENDED one)
    tk=s.ph[k][0]
    if not tk: return ()
    i=tk[-1]; v=s.vis[i]
    if v[0] in 'CE':
        own=tuple(x for x in v[4] if x==k); s.vis[i]=v[:4]+(tuple(x for x in v[4] if x!=k),)+v[5:]; return own
    return ()
def acts(s,ask=True):
    for p in (0,1,2):
        at=[t for t in (0,1) if p in s.sit[t]]
        if not at:
            for t in (0,1):
                if not s.sit[t] and (s.tab[t]<0 or (not s.seat[s.tab[t]][0] and not group(s,s.tab[t]))): yield ('sit',p,t)
        elif all(s.tab[t]<0 or not s.seat[s.tab[t]][0] for t in at) and not any(v[5] is not None and any(PP[x]==p for x in v[5]) for v in s.vis): yield ('leave',p)
    for k in (0,1,2):
        at=[t for t in (0,1) if PP[k] in s.sit[t]]
        for t in at: yield ('scan',k,t)
        if at and s.ph[k][0]:
            i=s.ph[k][0][-1]; v=s.vis[i]
            if v[0]=='E': continue
            here=(v[0]=='C' and v[1] in at) or (v[0]=='S' and any(s.tab[t]==v[2] for t in at))
            if not here: continue
            if len(v[4])<2 and v[5] is None and not(v[0]=='S' and not cansend(s,v)): yield ('add',k)
            if v[4] and v[5] is None and cansend(s,v): yield ('send',k)
            if v[5] is not None: yield ('undo',k)
    for i,v in enumerate(s.vis):
        if v[5] is not None: yield ('timer',i)
        if v[0]=='C': yield ('idle',i)
    for t in (0,1):
        sid=s.tab[t]
        if sid<0 and s.sit[t]:
            c=choosing(s,t)
            if c is None: yield ('open',t,'none',0);yield ('open',t,'none',1)
            else:
                same=all(PP[k] in s.sit[t] for k in range(3) if ismem(s,k,c))
                for o in (0,1):
                    yield ('open',t,'same' if same else 'other',o); yield ('open',t,'none',o)
        if sid>=0 and s.sit[t] and t==tables(s,sid)[0]:
            c=cur(s,sid); g=group(s,sid)
            if c is None or g<=s.bills[c][0]: yield ('staff',sid)
        if sid>=0 and not s.seat[sid][0]: yield ('clean',sid)
        yield ('pause',t)
    for i,b in enumerate(s.bills):
        if b[2]: yield ('pay',i)
        elif b[4] in s.seat and not any(i<j and b[4]==s.bills[j][4] and 0 for j in range(len(s.bills))): yield ('reopen',i)
    a,b=s.tab
    if a>=0 and b<0 and not s.sit[1]: yield ('move',0,1)
    if b>=0 and a<0 and not s.sit[0]: yield ('move',1,0)
    if a>=0 and b>=0 and a!=b and s.seat[a][0] and s.seat[b][0] and s.sit[0] and s.sit[1]:
        ok=all(not (x[2] and x[3]) for x in s.bills if x[4] in(a,b))
        if ok: yield ('merge',a,b);yield ('merge',b,a)
    yield ('restart',)
def step(s,a,ask=True):
    s=s.cp(); n=a[0]
    if n=='sit': s.sit[a[2]]=F({a[1]})
    elif n=='leave':
        for t in (0,1): s.sit[t]-={a[1]}
    elif n=='scan':
        k,t=a[1:]; sid=s.tab[t]; tk=s.ph[k][0]; curv=tk[-1] if tk else None
        live=curv is not None and s.vis[curv][0]!='E' and ((s.vis[curv][0]=='C' and s.vis[curv][1]==t) or (s.vis[curv][0]=='S' and sid>=0 and s.vis[curv][2]==sid))
        if live: return None
        own=leave_choosing(s,k)
        if curv is not None and s.vis[curv][0]=='C': tk=tk[:-1]
        if sid>=0 and fresh(s,sid):
            i=attached(s,sid)
            if i is None: s.vis.append(('S',t,sid,s.seat[sid][1],(),None)); i=len(s.vis)-1
        else:
            i=choosing(s,t)
            if i is not None and ask:
                others=[q for q in range(3) if q!=k and ismem(s,q,i)]
                if any(PP[q]!=PP[k] for q in others): end(s,i); i=None
            if i is None: s.vis.append(('C',t,-1,0,(),None)); i=len(s.vis)-1
        v=s.vis[i]; s.vis[i]=v[:4]+((v[4]+own)[:2],)+v[5:]
        s.ph[k]=(tk+(i,),s.ph[k][1])
    elif n=='add':
        i=s.ph[a[1]][0][-1]; v=s.vis[i]; s.vis[i]=v[:4]+(v[4]+(a[1],),)+v[5:]
    elif n=='send':
        i=s.ph[a[1]][0][-1]; v=s.vis[i]; s.vis[i]=v[:4]+((),v[4])
    elif n=='undo':
        i=s.ph[a[1]][0][-1]; v=s.vis[i]; s.vis[i]=v[:4]+(v[5]+v[4],None)
    elif n=='restart':
        ch=False
        for i,v in enumerate(s.vis):
            if v[5] is not None: s.vis[i]=v[:4]+(v[5]+v[4],None); ch=True
        if not ch: return None
    elif n=='timer':
        i=a[1]; v=s.vis[i]; lines=v[5]
        # an ENDED visit whose seating was merged keeps its pending target (v[2] rewritten by merge)
        tgt=None
        if v[0]=='C' and cansend(s,v): 
            t=v[1]; s.seat[s.ns]=(True,1); s.tab[t]=s.ns; tgt=s.ns; v=('S',t,s.ns,1,v[4],None); s.ns+=1; s.vis[i]=v
        elif v[0]=='S' and cansend(s,v): tgt=v[2]; s.vis[i]=v[:5]+(None,)
        elif v[0]=='M': tgt=None
        if tgt is None:
            s.vis[i]=v[:4]+(lines+v[4],None)
        else:
            g=group(s,tgt)
            for x in lines:
                if PP[x] not in g: raise Bad('line of phone %d ordered for %s'%(x,set(g)))
            order(s,tgt,g); c=cur(s,tgt)
            if not g<=s.bills[c][0]: raise Bad('order on foreign bill')
    elif n=='idle':
        i=a[1]
        if s.vis[i][5] is not None: return None
        end(s,i)
    elif n=='open':
        t,ans,o=a[1:]; c=choosing(s,t); sid=s.ns; s.ns+=1; s.seat[sid]=(True,1); s.tab[t]=sid
        if c is not None:
            v=s.vis[c]
            if ans=='same': s.vis[c]=('S',t,sid,1)+v[4:]
            else: end(s,c)
        if o: order(s,sid,group(s,sid))
    elif n=='staff':
        sid=a[1]; o,p=s.seat[sid]
        if not o:
            s.seat[sid]=(True,p+1); i=attached(s,sid)
            if i is not None: end(s,i)
            for t in tables(s,sid):
                c=choosing(s,t)
                if c is not None: end(s,c)
        order(s,sid,group(s,sid))
    elif n=='clean':
        sid=a[1]; i=attached(s,sid)
        if i is not None: end(s,i)
        for t in tables(s,sid): s.tab[t]=-1; s.paused[t]=0
        del s.seat[sid]
    elif n=='pay':
        b=s.bills[a[1]]; s.bills[a[1]]=b[:2]+(False,True,b[4]); sid=b[4]
        if cur(s,sid) is None: s.seat[sid]=(False,s.seat[sid][1])
        i=attached(s,sid)
        if i is not None and not any(s.bills[x][2] for x in visible(s,s.vis[i])):
            v=s.vis[i]; s.vis[i]=v[:4]+((),None)  # Paid: unsent cart and pending send are dropped, staff are told
    elif n=='reopen':
        b=s.bills[a[1]]; sid=b[4]; s.bills[a[1]]=b[:2]+(True,True,sid); s.seat[sid]=(True,s.seat[sid][1])
    elif n=='move':
        f,t=a[1:]; sid=s.tab[f]
        if len(tables(s,sid))>1 or not s.seat[sid][0]: return None
        c=choosing(s,t)
        if c is not None: end(s,c)
        s.tab[t]=sid; s.tab[f]=-1; s.sit[t]=s.sit[f]; s.sit[f]=F(); s.paused[t]=s.paused[f]; s.paused[f]=0
    elif n=='merge':
        x,y=a[1:]  # x absorbed into y
        for sid in (x,y):
            i=attached(s,sid)
            if i is not None:
                if s.vis[i][5] is not None: # §3.4: pending of a merged table comes back
                    v=s.vis[i]; s.vis[i]=v[:4]+(v[5]+v[4],None)
                end(s,i)
        g=group(s,x)|group(s,y); newp=s.seat[y][1]+1
        ob=[i for i,b in enumerate(s.bills) if b[2] and b[4] in (x,y)]
        links=F({(y,newp)})
        for i in ob: links|=s.bills[i][1]
        if ob:
            keep=ob[0]; s.bills[keep]=(g,links,True,False,y)
            for i in ob[1:]: s.bills[i]=(g,links,False,True,-1)
        for i,b in enumerate(s.bills):
            if b[4]==x: s.bills[i]=b[:4]+(y,)
        for t in tables(s,x): s.tab[t]=y
        del s.seat[x]; s.seat[y]=(True,newp)
        for t in tables(s,y):
            c=choosing(s,t)
            if c is not None: end(s,c)
    elif n=='pause': s.paused[a[1]]^=1
    if sum(v[0]=='C' and v[1]==0 for v in s.vis)>1 or sum(v[0]=='C' and v[1]==1 for v in s.vis)>1: raise Bad('two choosing')
    ss=[v[2] for v in s.vis if v[0]=='S']
    if len(ss)!=len(set(ss)): raise Bad('two attached')
    upd_seen(s); return s
if __name__=='__main__':
    ask=sys.argv[1]!='noask'; depth=int(sys.argv[2]); runs=int(sys.argv[3]); t0=time.time()
    seen={init().key()}; fr=[(init(),())]; steps=0; bad={}
    for d in range(depth):
        nx=[]
        for s,path in fr:
            for a in acts(s):
                steps+=1
                try: n=step(s,a,ask)
                except Bad as e: bad.setdefault(str(e).split(' bill')[0][:28],(str(e),path+(a,))); continue
                if n is None: continue
                k=n.key()
                if k not in seen: seen.add(k); nx.append((n,path+(a,)))
        fr=nx; print('depth',d+1,'states',len(seen),'steps',steps,'bad',len(bad),round(time.time()-t0),flush=True)
    random.seed(7); rs=0
    for r in range(runs):
        s=init(); path=()
        for _ in range(60):
            a=random.choice([x for x in acts(s)]); rs+=1
            try: n=step(s,a,ask)
            except Bad as e: bad.setdefault('R '+str(e).split(' bill')[0][:28],(str(e),path+(a,))); break
            if n is not None: s=n; path+=(a,)
    print('random steps',rs)
    for k,v in bad.items(): print(v[0],'|',' > '.join(map(str,v[1])))

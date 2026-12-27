# The Somatic athlete, sculpted as distance fields: every shape is a formula, so every surface is perfectly smooth.
import numpy as np, json, sys
# Run: python3 web/scripts/athlete.py 1.25   (needs numpy). Writes friend.bin and friend.json, takes about 5 seconds.
from pathlib import Path
O=str(Path(__file__).resolve().parent.parent/'src/cloud/assets')+'/'
# Where the joints sit in the rest pose, arms out, in metres.
R={"hips": [-0.0, 0.9208, -0.0],
   "left_upLeg": [0.0947, 0.8972, 0.0009],
   "left_leg": [0.0947, 0.5026, 0.0424],
   "left_foot": [0.0947, 0.0771, -0.025],
   "right_upLeg": [-0.0947, 0.8972, 0.0009],
   "right_leg": [-0.0947, 0.5027, 0.0424],
   "right_foot": [-0.0947, 0.0771, -0.025],
   "spine_1": [-0.0, 0.9208, -0.0],
   "spine_4": [-0.0, 1.0792, -0.0],
   "neck_1": [0.0, 1.4609, -0.0147],
   "head": [0.0, 1.6037, 0.0215],
   "right_shoulder_1": [-0.0842, 1.4404, -0.0127],
   "right_arm": [-0.2163, 1.4053, -0.0146],
   "right_forearm": [-0.4669, 1.4056, -0.0142],
   "right_hand": [-0.7184, 1.4058, 0.0076],
   "right_handMidEnd": [-0.9125, 1.4059, 0.0272],
   "left_shoulder_1": [0.0842, 1.4404, -0.0127],
   "left_arm": [0.2163, 1.4053, -0.0146],
   "left_forearm": [0.4669, 1.4056, -0.0145],
   "left_hand": [0.7184, 1.4058, 0.0076],
   "left_handMidEnd": [0.9127, 1.4059, 0.0276]}
L=np.linalg.norm
def ell(p,c,r):
    c=np.array(c);r=np.array(r);k0=L((p-c)/r,axis=1);k1=L((p-c)/r**2,axis=1);return k0*(k0-1)/(k1+1e-9)
def cone(p,a,b,ra,rb):
    a=np.array(a,float);b=np.array(b,float);d=b-a;t=np.clip(((p-a)@d)/(d@d),0,1);return L(p-a-t[:,None]*d,axis=1)-(ra+(rb-ra)*t)
def un(a,b,k):
    h=np.clip(.5+.5*(b-a)/k,0,1);return b+(a-b)*h-k*h*(1-h)
def cut(a,b,k): return -un(-a,b,k)          # a without b, rounded edge
def both(a,b,k): return -un(-a,-b,k)
def ss(a,b,x):
    t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
sym=lambda p: np.stack([abs(p[:,0]),p[:,1],p[:,2]],1)
HC=np.array([0,1.662,.012]);HR=np.array([.168,.176,.166])
def head(p): return ell(p,HC,HR)
def neck(p): return cone(p,(0,1.40,-.008),(0,1.53,.004),.056,.05)
def torso(p):
    q=sym(p);d=ell(p,(0,1.295,.004),(.176,.155,.116))
    d=un(d,cone(q,(.05,1.375,-.006),(.165,1.392,-.012),.075,.058),.06)
    d=un(d,ell(q,(.075,1.325,.062),(.078,.062,.052)),.05)      # chest
    d=un(d,ell(p,(0,1.12,.004),(.138,.17,.102)),.07)
    return un(d,ell(p,(0,.965,-.004),(.155,.105,.118)),.07)
def arm(q):
    d=cone(q,(.2,1.4,-.0146),(.4669,1.4056,-.0145),.05,.041)
    d=un(d,ell(q,(.235,1.41,-.014),(.066,.057,.056)),.04)       # shoulder
    d=un(d,ell(q,(.35,1.411,-.004),(.08,.047,.046)),.03)        # biceps
    d=un(d,cone(q,(.4669,1.4056,-.0145),(.73,1.4058,.0076),.041,.031),.02)
    return un(d,ell(q,(.545,1.407,-.008),(.085,.045,.043)),.03)
def leg(q):
    d=cone(q,(.0947,.8972,.0009),(.0947,.5026,.0424),.084,.054)
    d=un(d,ell(q,(.1,.74,.034),(.072,.15,.07)),.05)
    d=un(d,cone(q,(.0947,.5026,.0424),(.0947,.09,-.024),.052,.036),.02)
    d=un(d,ell(q,(.0947,.505,.062),(.04,.045,.036)),.03)        # knee
    return un(d,ell(q,(.097,.375,.0),(.053,.115,.057)),.04)     # calf
def skin_arm(q): return arm(q)
def jersey(p):
    q=sym(p); out=un(torso(q)-.013,cone(q,(.17,1.398,-.012),(.345,1.407,-.012),.074,.083),.045)
    out=un(out,ell(q,(0,1.02,-.002),(.168,.09,.128)),.05)
    # solid cloth, hollowed only where you can see in: the sleeves and the collar
    neckhole=cone(q,(0,1.445,.012),(0,1.62,.03),.076,.12)
    d=cut(out,both(out+.012,.285-abs(q[:,0]),.004),.004); d=cut(d,neckhole,.01)
    d=both(d,abs(q[:,0])-.338,.007)                                   # sleeve ends
    return both(d,.985+.012*np.cos(q[:,0]*9)-q[:,1],.006)        # hem
def shorts(q):
    a=ell(q,(0,.965,-.004),(.167,.115,.129))
    b=cone(q,(.082,.93,.004),(.106,.655,.03),.1,.109)
    out=un(a,b,.05)
    d=cut(out,both(out+.012,q[:,1]-.76,.004),.004)
    d=both(d,.688+.03*(q[:,0]-.1)-q[:,1],.006); return both(d,q[:,1]-1.035,.006)
def shoe0(q):
    d=ell(q,(.102,.05,.112),(.057,.05,.083))
    d=un(d,cone(q,(.1,.058,.07),(.096,.072,-.03),.05,.05),.03)
    d=un(d,ell(q,(.096,.062,-.052),(.047,.07,.052)),.03)
    return un(d,cone(q,(.0955,.09,-.03),(.0952,.128,-.032),.049,.052),.025)
def shoe(q):
    d=shoe0(q); d=cut(d,cone(q,(.0952,.118,-.03),(.0952,.2,-.034),.042,.05),.006); return both(d,.021-q[:,1],.004)
def sole(q):
    f=q.copy(); f[:,1]=.046; spring=.016*ss(.1,.19,q[:,2])*1.0
    side=shoe0(f)-.0065; y=q[:,1]-spring*.8
    return both(both(side,y-.031,.008),-.0005-y,.006)
def sock(q):
    d=cone(q,(.0947,.215,-.006),(.0947,.08,-.025),.047,.044); return both(cut(d,d+.012,.004),q[:,1]-.212,.006)
def glove(q):
    d=ell(q,(.782,1.405,.008),(.058,.031,.049))
    for z,l in ((-.026,.862),(.008,.876),(.042,.866)): d=un(d,cone(q,(.815,1.405,z),(l,1.401,z*1.12),.0215,.0205),.012)
    d=un(d,cone(q,(.765,1.402,.04),(.812,1.398,.088),.0215,.0195),.016)
    c=both(cone(q,(.66,1.4055,.004),(.76,1.4055,.009),.04,.047),abs(q[:,0]-.716)-.018,.012)
    return un(d,c,.006)
TY=1.724
def bandy(p): return p[:,1]+.10*(p[:,2]-.012)-TY
def band(p):
    d=head(p)-.0125; return both(cut(d,head(p)+.004,.004),abs(bandy(p))-.0335,.011)
def knot(p):
    d=ell(p,(0,1.742,-.178),(.026,.024,.02))
    return d
def tails(p):
    def rib(pts,w):
        d=None
        for a,b in zip(pts[:-1],pts[1:]):
            q=p.copy(); a=np.array(a);b=np.array(b); s=np.array([1/w,1,1.0]); m=(a+b)/2
            t=cone((q-m)*s+m,(a-m)*s+m,(b-m)*s+m,.0085,.0085); d=t if d is None else un(d,t,.008)
        return d
    a=rib([(.012,1.742,-.186),(.034,1.725,-.225),(.05,1.685,-.255),(.055,1.64,-.262)],2.3)
    b=rib([(-.012,1.742,-.186),(-.03,1.735,-.23),(-.038,1.71,-.268),(-.036,1.675,-.292)],2.3)
    return np.minimum(a,b)
def pod(q):
    return un(ell(q,(.1705,1.652,.016),(.0125,.0145,.0145)),cone(q,(.178,1.65,.018),(.1795,1.612,.030),.0058,.0056),.006)
def skinhead(p): return head(p)
def nets(f,lo,hi,h):
    lo=np.array(lo,float);n=np.ceil((np.array(hi)-lo)/h).astype(int)+1
    G=np.stack(np.meshgrid(*[lo[i]+h*np.arange(n[i]) for i in range(3)],indexing='ij'),-1)
    S=np.concatenate([f(b) for b in np.array_split(G.reshape(-1,3),40)]).reshape(n)
    I=S<0; cid=-np.ones(n-1,int); c=np.zeros(n-1,int)
    for a in (0,1):
        for b in (0,1):
            for d in (0,1): c+=I[a:n[0]-1+a,b:n[1]-1+b,d:n[2]-1+d]
    act=(c>0)&(c<8); cid[act]=np.arange(act.sum()); ij=np.argwhere(act); P=np.zeros((len(ij),3));W=np.zeros(len(ij))
    cor=[(a,b,d) for a in(0,1) for b in(0,1) for d in(0,1)]
    for u in cor:
        for ax in range(3):
            if u[ax]: continue
            v=list(u);v[ax]=1; A=S[tuple((ij+u).T)];B=S[tuple((ij+v).T)]; m=(A<0)!=(B<0); t=np.where(m,A/(A-B+1e-12),0)
            e=np.array(u,float)+t[:,None]*np.eye(3)[ax]; P[m]+=e[m];W+=m
    P=lo+h*(ij+P/W[:,None]); F=[]
    for ax in range(3):
        b,d=(ax+1)%3,(ax+2)%3; sl0=[slice(None)]*3;sl1=[slice(None)]*3;sl0[ax]=slice(0,-1);sl1[ax]=slice(1,None)
        x=I[tuple(sl0)]!=I[tuple(sl1)]; e=np.argwhere(x); e=e[(e[:,b]>0)&(e[:,d]>0)&(e[:,b]<n[b]-1)&(e[:,d]<n[d]-1)]
        def at(i,j): q=e.copy();q[:,b]-=i;q[:,d]-=j;return cid[tuple(q.T)]
        q=np.stack([at(1,1),at(0,1),at(0,0),at(1,0)],1); fl=~I[tuple(e.T)]; q[fl]=q[fl][:,::-1]; F.append(q)
    F=np.concatenate(F); g=lambda P: np.stack([(f(P+d)-f(P-d))/(2*8e-4) for d in np.eye(3)*8e-4],1)
    for _ in range(3): G_=g(P); P=P-(f(P)[:,None]*G_/(L(G_,axis=1)**2+1e-6)[:,None]).clip(-h*.5,h*.5)
    N=g(P);N/=L(N,axis=1,keepdims=True)+1e-9
    # split each four-sided face along its shorter diagonal
    s=L(P[F[:,0]]-P[F[:,2]],axis=1)<=L(P[F[:,1]]-P[F[:,3]],axis=1)
    T=np.concatenate([F[s][:,[0,1,2]],F[s][:,[0,2,3]],F[~s][:,[0,1,3]],F[~s][:,[1,2,3]]]); return P,N,T
SEG=dict(hips=0,waist=1,chest=2,neck=3,head=4,tail=12); LS=dict(clav=5,arm=6,fore=7,hand=8,thigh=9,shin=10,foot=11,hipH=21,kneeH=22,shH=23,elH=24)
def side(n,l): # left/right index
    i=LS[n]; return np.where(l,i,i+8) if i<21 else np.where(l,i,i+4)
def three(u): return np.maximum(0,1-2*u),1-abs(2*u-1),np.maximum(0,2*u-1)
def weights(P,kind):
    n=len(P);W=np.zeros((n,29));x,y,z=P.T;l=x>=0;ax=abs(x);r=np.arange(n)
    def add(s,w): W[r,s if np.ndim(s) else np.full(n,s)]+=w
    if kind in('head','band','knot','pod'): add(4,1.);return W
    if kind=='tail':
        t=ss(-.18,-.24,z); add(4,1-t);add(12,t);return W
    if kind in('shoe','sole'): add(side('foot',l),1.);return W
    if kind=='glove':
        t=ss(.70,.735,ax);add(side('fore',l),1-t);add(side('hand',l),t);return W
    if kind=='neck':
        t=ss(1.42,1.50,y);add(2,1-t);add(4,t);return W
    if kind in('leg','sock'):
        k=ss(.5026+.075,.5026-.075,y);a,b,c=three(k);h=ss(.97,.80,y);p,q,s=three(h);f=ss(.13,.075,y)
        add(0,p);add(side('hipH',l),q);add(side('thigh',l),s*a);add(side('kneeH',l),s*b);add(side('shin',l),s*c*(1-f));add(side('foot',l),s*c*f);return W
    if kind=='shorts':
        h=ss(.985,.79,y);p,q,s=three(h);m=ss(-.03,.03,x)
        for g,on in((True,m),(False,1-m)):
            L_=np.full(n,g); add(side('hipH',L_),q*on);add(side('thigh',L_),s*on)
        add(0,p);return W
    if kind=='arm':
        u=ss(.15,.31,ax); e=ss(.4669-.06,.4669+.06,ax);a,b,c=three(e);p,q,s=three(u)
        add(side('clav',l),p);add(side('shH',l),q);add(side('arm',l),s*a);add(side('elH',l),s*b);add(side('fore',l),s*c);return W
    # jersey
    w0=1-ss(.95,1.05,y);c=ss(1.05,1.22,y);u=ss(.15,.31,ax)*ss(1.2,1.31,y);p,q,s=three(u);cl=ss(0,.6,u)
    add(0,w0*(1-u));add(1,(1-w0)*(1-c)*(1-u));add(2,(1-w0)*c*(1-u)*(1-.0));t=u
    k=np.stack([np.maximum(0,1-abs(t-.33)/.33),np.maximum(0,1-abs(t-.66)/.34),np.maximum(0,(t-.66)/.34)],1);k=k/(k.sum(1,keepdims=True)+1e-9)
    add(side('clav',l),t*k[:,0]);add(side('shH',l),t*k[:,1]);add(side('arm',l),t*k[:,2]);return W
MATS=['skin','jersey','shorts','shoe','sole','glove','band','knot','sock','pod']
hf=float(sys.argv[1]) if len(sys.argv)>1 else 1.
half=lambda f:(lambda p:f(sym(p)))
parts=[('head','skin',skinhead,(-.19,1.46,-.18),(.19,1.86,.2),.0075,0),('neck','skin',neck,(-.08,1.33,-.08),(.08,1.6,.08),.008,0),
 ('jersey','jersey',jersey,(-.37,.95,-.16),(.37,1.52,.16),.0066,0),('shorts','shorts',half(shorts),(-.24,.64,-.17),(.24,1.06,.18),.0068,0),
 ('arm','skin',skin_arm,(.13,1.33,-.1),(.76,1.49,.08),.0072,1),('leg','skin',leg,(.0,.06,-.1),(.21,.98,.14),.0078,1),
 ('sock','sock',sock,(.03,.07,-.1),(.16,.23,.06),.006,1),('shoe','shoe',shoe,(.03,.01,-.13),(.18,.2,.21),.0055,1),('sole','sole',sole,(.03,-.01,-.13),(.18,.06,.22),.0055,1),
 ('glove','glove',glove,(.68,1.34,-.07),(.92,1.47,.13),.005,1),('band','band',band,(-.2,1.66,-.2),(.2,1.79,.21),.006,0),('knot','knot',knot,(-.05,1.7,-.21),(.05,1.78,-.14),.005,0),
 ('tail','knot',tails,(-.1,1.6,-.32),(.1,1.78,-.16),.0048,0),('pod','pod',pod,(.15,1.59,-.01),(.2,1.68,.05),.0036,1)]
Ps,Ns,Ts,Ws,Ms=[],[],[],[],[];base=0
for kind,mat,f,lo,hi,h,mir in parts:
    P,N,T=nets(f,lo,hi,h*(hf if kind in('arm','leg','head','neck') else 1.12))
    # skin hidden by clothes is removed, so nothing can poke through
    keep=np.ones(len(P),bool);ax=abs(P[:,0])
    if kind=='arm': keep=ax>.292
    if kind=='leg': keep=(P[:,1]<.79)&(P[:,1]>.10)
    if kind=='neck': keep=(P[:,1]>1.36)&(head(P)>-.012)
    if kind=='sock': keep=P[:,1]>.095
    m=keep[T].all(1);T=T[m];used=np.unique(T);re=-np.ones(len(P),int);re[used]=np.arange(len(used));P,N,T=P[used],N[used],re[T]
    if mir: k=len(P);P=np.concatenate([P,P*[-1,1,1]]);N=np.concatenate([N,N*[-1,1,1]]);T=np.concatenate([T,T[:,::-1]+k])
    W=weights(P,kind);W/=W.sum(1,keepdims=True)+1e-9
    Ps.append(P);Ns.append(N);Ts.append(T+base);Ws.append(W);Ms.append(np.full(len(P),MATS.index(mat)));base+=len(P);print(kind,len(P),len(T))
P=np.concatenate(Ps);N=np.concatenate(Ns);T=np.concatenate(Ts);W=np.concatenate(Ws);M=np.concatenate(Ms)
vol=np.einsum('ij,ij->i',P[T[:,0]],np.cross(P[T[:,1]],P[T[:,2]])).sum()/6;print('volume',vol)
if vol<0:T=T[:,::-1]
# soft shade where surfaces meet, read straight from the shapes
hs=lambda f:(lambda p:f(sym(p)))
ALL=[head,neck,hs(jersey),hs(shorts),hs(arm),hs(leg),hs(shoe),hs(sole),hs(glove),band,knot,tails]
occ=np.zeros(len(P));tot=0
for t,wt in((.012,1.),(.028,.9),(.055,.75),(.095,.5)):
    q=P+N*t;d=np.min([f(q) for f in ALL],0);occ+=wt*np.clip(1-d/t,0,1);tot+=wt
AO=np.clip(1-1.15*occ/tot,0,1);print('shade',AO.min(),AO.mean())
o=np.argsort(-W,1)[:,:4];w4=np.take_along_axis(W,o,1);w4/=w4.sum(1,keepdims=True);o[w4<1e-3]=0
wb=(w4*255).round().astype(int);wb[:,0]+=255-wb.sum(1);box=abs(P).max()*1.0001;n=len(P)
seg=['hips','waist','chest','neck','head']+[s+b for s in('l_','r_') for b in('clav','arm','fore','hand','thigh','shin','foot','tail')]
rest=dict(R);rest['neck_1']=[0,1.44,-.008];rest['head']=[0,1.50,.0]
info=dict(vertices=n,triangles=len(T),box=box,mats=MATS,seg=seg,rest=rest,paint='friend',at={});blob=b''
for k,a in [('pos',np.concatenate([(P/box*32767).round(),M[:,None]],1).astype('<i2')),('nor',np.concatenate([(N*127).round(),(AO*127).round()[:,None]],1).astype(np.int8)),('idx',o.astype(np.uint8)),('wgt',wb.astype(np.uint8)),('tri',T.reshape(-1).astype('<u4'))]:
    blob+=b'\0'*((4-len(blob)%4)%4);info['at'][k]=len(blob);blob+=a.tobytes()
open(O+'friend.bin','wb').write(blob);json.dump(info,open(O+'friend.json','w'));print('total',n,len(T),len(blob)//1024,'KB')

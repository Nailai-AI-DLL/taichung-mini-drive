# 市府人行道範圍（data.gov.tw 178341）和遊戲道路逐段比對。在專案根目錄執行：python3 tools/research/sidewalk-compare.py
# 需要 numpy、Pillow 與 data/gov/sidewalk/shp/。
import struct,collections as C,sys
b=open('data/gov/sidewalk/shp/sidewalk.dbf','rb').read()
n,h,r=struct.unpack('<IHH',b[4:12]);F=[];o=32
while b[o]!=13:
    F.append((b[o:o+11].split(b'\0')[0].decode('big5','replace'),chr(b[o+11]),b[o+16],b[o+17]));o+=32
rows=[]
for i in range(n):
    q=h+i*r+1;v={}
    for f,t,l,d in F: v[f]=b[q:q+l].decode('big5','replace').strip();q+=l
    rows.append(v)
import struct,json,math,collections as C,numpy as np,pickle,sys
from PIL import Image,ImageDraw
Image.MAX_IMAGE_PIXELS=None
P=''
b=open(P+'data/gov/sidewalk/shp/sidewalk.shp','rb').read()
o=100;polys=[]
while o<len(b):
    l=struct.unpack('>i',b[o+4:o+8])[0]*2;r=b[o+8:o+8+l];o+=8+l
    if struct.unpack('<i',r[:4])[0]!=5: polys.append([]);continue
    np_,nt=struct.unpack('<ii',r[36:44]);pa=list(struct.unpack(f'<{np_}i',r[44:44+4*np_]))+[nt]
    a=np.frombuffer(r,'<f8',nt*2,44+4*np_).reshape(-1,2);a=np.stack([a[:,0]-215452,2673449-a[:,1]],1)
    polys.append([a[pa[i]:pa[i+1]] for i in range(np_)])
def sa(q): return .5*float(np.sum(q[:-1,0]*q[1:,1]-q[1:,0]*q[:-1,1]))
X0,Z0,X1,Z1=-4100,-4000,8650,4000;K=2
im=Image.new('L',((X1-X0)*K,(Z1-Z0)*K));d=ImageDraw.Draw(im);n=0;A=0;D=C.Counter();W=[];wbad=[]
for i,pl in enumerate(polys):
    if not pl: continue
    c=pl[0].mean(0)
    if not(X0<c[0]<X1 and Z0<c[1]<Z1): continue
    n+=1;D[rows[i]['VILL_NAME']]+=1;ar=sum(sa(q) for q in pl);A+=abs(ar)
    s0=np.sign(sa(pl[0]))
    for q in pl: d.polygon([((x-X0)*K,(z-Z0)*K) for x,z in q],fill=1 if np.sign(sa(q))==s0 else 0)
    w=float(rows[i]['SW_WTH']);L=float(rows[i]['SW_LENG']);W.append((w,L,abs(ar)))
W=np.array(W);print('範圍內',n,'面積ha',round(A/1e4,1),'長km',round(W[:,1].sum()/1000),D.most_common())
print('寬度分位(長度權重前)',np.percentile(W[:,0],[0,5,25,50,75,95,100]).round(2),'面積/(長x寬) 分位',np.percentile(W[:,2]/np.maximum(W[:,0]*W[:,1],.1),[5,25,50,75,95]).round(2))
G=np.asarray(im)
# 評估文件的數字是 0065 之前的地圖;要重現請把那一版 world.json 的路徑當參數
import sys
w=json.load(open(sys.argv[1] if len(sys.argv)>1 else P+'public/map/range-a/world.json'))
off=np.arange(0,30,.25);S=[]
for ri,r in enumerate(w['roads']):
    if r.get('elev') and any(r['elev']) or r.get('layer'): continue
    p=np.array(r['pts']).reshape(-1,2)/10
    for a,c in zip(p,p[1:]):
        L=math.hypot(*(c-a))
        if L<.5: continue
        t=(c-a)/L;k=max(1,round(L/10))
        for j in range(k):
            m=a+t*L*(j+.5)/k
            for sd in(1,-1):
                q=m+np.outer(off,np.array([-t[1],t[0]])*sd)
                ix=((q[:,0]-X0)*K).astype(int);iz=((q[:,1]-Z0)*K).astype(int)
                ok=(ix>=0)&(iz>=0)&(ix<G.shape[1])&(iz<G.shape[0])
                v=np.zeros(len(off),bool);v[ok]=G[iz[ok],ix[ok]]>0
                h=r['width']/2;lim=int((h+9)/.25);e=np.flatnonzero(v[:lim])
                if len(e):
                    s=e[0];f=s
                    while f<len(v) and v[f]:f+=1
                    S.append((ri,sd,L/k,h,r['sidewalk'],off[s]-h,(f-s)*.25))
                else:S.append((ri,sd,L/k,h,r['sidewalk'],np.nan,0))
S=np.array(S)
hw=[w['roads'][int(i)]['highway'] for i in S[:,0]];hw=np.array(hw);has=~np.isnan(S[:,5])
print('類別: 單側km | 遊戲有% | 市府有% | 遊戲有市府無% | 市府有遊戲無% | 對到時路緣差中位/P10/P90 | 寬中位 vs 遊戲')
for k in('primary','secondary','tertiary','residential','unclassified','service'):
    m=hw==k;L=S[:,2];T=L[m].sum();g=S[:,4]>0
    f=lambda c:round(100*L[m&c].sum()/T)
    mm=m&has;e=S[mm,5];ww=S[mm,6]
    print(k,round(T/1000),f(g),f(has),f(g&~has),f(has&~g),np.percentile(e,[50,10,90]).round(1),np.median(ww),np.median(S[mm,4]))
m=(hw!='service');L=S[:,2];g=S[:,4]>0;T=L[m].sum();f=lambda c:round(100*L[m&c].sum()/T)
print('不含 service:遊戲有',f(g),'市府有',f(has),'遊戲有市府無',f(g&~has))
m&=has;e=S[:,5];T=L[m].sum()
print('對到者路緣差:±1m',f(abs(e)<=1),'外1-3m',f((e>1)&(e<=3)),'外>3m',f(e>3),'內>1m',f(e<-1))
key={}
for i,s0 in enumerate(S): key.setdefault((s0[0],s0[1]),[]).append(i)
part=sum(L[v].sum() for v in key.values() if .001<L[v][has[v]].sum()/L[v].sum()<=.8)
print('路側只有部分長度有人行道(0-80%)',round(100*part/L.sum()),'%')

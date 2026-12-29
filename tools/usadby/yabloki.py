"""Усадьба «Два яблока» — выдумка, шутка создателей карты: архив Dva-Yabloka-1739-Complete-III → yab1.glb. Геометрия — как в архиве, сделано вот что:
   — двери, через которые ходят, открыты (open_doors); закрытые створки уличных дверей — отдельным узлом Shut: их видно, пока комнаты не загружены;
   — второй этаж (810 тыс. треугольников) остаётся весь, до последней грани и бусины: он и задуман самым подробным местом карты. simp.cpp с нулевым
     допуском только раздаёт гладкие нормали (fewer); круглые яблоки и лепестки в саду — восьмигранники;
   — каждому треугольнику — материал сайта (assign), картины и карты — на одном листе (sheet);
   — рисунок для карты — в usadby.json (plan), остальные дворы там не меняются: сначала plan2d.py, потом этот файл с ключом --plan.
       g++ -O2 -o /tmp/usadby/simp tools/usadby/simp.cpp
       SRC=архивы/ OUT=/tmp/usadby/ python3 tools/usadby/yabloki.py [--plan usadby.json]
       node --max-old-space-size=6500 tools/glb_light.js /tmp/usadby/yab1.glb /tmp/usadby/yab2.glb tools/usadby/yabloki.json      (четверть часа)
       g++ -O3 -march=native -shared -fPIC -pthread -o /tmp/usadby/bake.so tools/bake.cpp
       python3 tools/glb_glow.py /tmp/usadby/bake.so /tmp/usadby/yab1.glb /tmp/usadby/yab2.glb /tmp/usadby/yab3.glb tools/usadby/yabloki.json      (свет в комнатах, 5 минут)
       python3 tools/glb_web.py /tmp/usadby/yab3.glb models/dva-yabloka.glb.gz 512 --tight 8192 --nodes House,Yard,Shut
       python3 tools/glb_web.py /tmp/usadby/yab3.glb models/dva-yabloka-dom.glb.gz 4096 --tight 8192 --share models/dva-yabloka.glb.gz --nodes Hall,Through"""
import subprocess,sys; sys.dont_write_bytecode=True
from prep import *; from PIL import Image
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
IN=SRC+'Dva-Yabloka/Dva-Yabloka-Interiors.glb'
# --- материалы усадьбы: шероховатость у каждого своя, чтобы облегчитель их не слил
CLS.update({'Paving':(.93,0,None),'Garden walk':(.962,0,'#e3cda3'),'Garden sand':(.96,0,'#dcc499'),'Court loam':(.98,0,'#cfb285'),'Track':(.985,0,'#c9ac7f'),'House roof':(.62,.12,None),'Basin pond water':(.12,0,'#5f9a92'),'Greenhouse glass':(.16,.04,'#bfe3ea'),
 'Inside':(.875,0,None),'Gallery':(.6,0,None),'silk':(.88,0,None),'cloth':(.75,0,None),'leather':(.57,0,None),'gold':(.3,.62,None),'brass':(.36,.6,None),'steel':(.42,.6,None),'marble':(.27,.05,None),'Crystal':(.08,.14,None),'Paint':(.56,0,None),'walnut':(.36,0,None),'Iron':(.55,.35,None),'Orangery leaves':(.9,0,None),'Earth':(1,0,None),'Lamp glow':(.51,0,None)})
# --- чтение и упрощение
def rd():
    J,B,_=G.load(IN); nodes=[];mats=[m['name'] for m in J['materials']]; N=[];M=[];T=[];C=[];U=[];H=[]
    for n in J['nodes']:
        k=len(nodes); nodes.append(n['name'])
        for p in J['meshes'][n['mesh']]['primitives']:
            v=G.acc(J,B,p['attributes']['POSITION']).astype(float); I=G.acc(J,B,p['indices']).ravel().reshape(-1,3).astype(int); m=J['materials'][p['material']]
            c=G.acc(J,B,p['attributes']['COLOR_0'])[:,:3].astype(float)*np.array(m['pbrMetallicRoughness'].get('baseColorFactor',[1,1,1,1])[:3]) if 'COLOR_0' in p['attributes'] else np.ones((len(v),3))*np.array(m['pbrMetallicRoughness'].get('baseColorFactor',[1,1,1,1])[:3])
            u=G.acc(J,B,p['attributes']['TEXCOORD_0']).astype(float) if 'TEXCOORD_0' in p['attributes'] else None
            N.append(np.full(len(I),k)); M.append(np.full(len(I),p['material'])); T.append(v[I]); C.append(c[I]); U.append(u[I] if u is not None else np.zeros((len(I),3,2))); H.append(np.full(len(I),u is not None))
    return J,B,nodes,mats,np.concatenate(N),np.concatenate(M),np.concatenate(T),np.concatenate(C),np.concatenate(U),np.concatenate(H)
def comps(T,key):
    """номер куска у каждого треугольника: связь по точкам (0,2 мм) внутри одного key"""
    q=np.concatenate([np.round(T.reshape(-1,3)*5000).astype(np.int64),np.repeat(key,3)[:,None]],1); _,inv=np.unique(q,axis=0,return_inverse=True); inv=inv.ravel().reshape(-1,3); n=inv.max()+1
    A=coo_matrix((np.ones(len(inv)*2),(np.r_[inv[:,0],inv[:,1]],np.r_[inv[:,1],inv[:,2]])),shape=(n,n)); _,lab=connected_components(A,directed=False); return lab[inv[:,0]]
def size(T,L):
    k=L.max()+1; lo=np.full((k,3),1e9); hi=np.full((k,3),-1e9)
    for d in range(3): np.minimum.at(lo[:,d],L,T[:,:,d].min(1)); np.maximum.at(hi[:,d],L,T[:,:,d].max(1))
    return np.sort(hi-lo,1)[:,::-1],(lo+hi)/2
def simp(T,grp,col,tol,U,H,crease=40,grid=5000):
    d=np.dtype([('g','<i4'),('c','<i4'),('t','<f8'),('x','<f8',9),('u','<f4',6),('h','<i4')]); a=np.zeros(len(T),d); a['g']=grp; a['c']=col; a['t']=tol; a['x']=T.reshape(-1,9); a['u']=U.reshape(-1,6); a['h']=H
    open(OUT+'s.in','wb').write(struct.pack('<i',len(T))+a.tobytes()); subprocess.run([OUT+'simp',OUT+'s.in',OUT+'s.out',str(crease),str(grid)],check=True)
    b=open(OUT+'s.out','rb').read(); n=struct.unpack('<i',b[:4])[0]; o=np.frombuffer(b[4:],np.dtype([('s','<i4'),('x','<f8',9),('u','<f4',6),('n','<f4',9)])); assert len(o)==n
    return o['s'].astype(int),o['x'].reshape(-1,3,3).astype(float),o['u'].reshape(-1,3,2).astype(float),o['n'].reshape(-1,3,3).astype(float)
# --- двери и мелочь
OUTER=['Facade_0','Facade_1','House_Roof']; IN0=['House_0','House_Lamps0','House_Ceil0']; IN1=['House_1','House_Lamps1','House_Ceil1']; VLT=['Vault_0','Vault_Roof']
def bbox(T,L):
    k=L.max()+1; lo=np.full((k,3),1e9); hi=np.full((k,3),-1e9)
    for d in range(3): np.minimum.at(lo[:,d],L,T[:,:,d].min(1)); np.maximum.at(hi[:,d],L,T[:,:,d].max(1))
    return lo,hi
def turn(T,w,hx,hz,deg):
    a=np.radians(deg); c,s=np.cos(a),np.sin(a); x,z=T[w][:,:,0]-hx,T[w][:,:,2]-hz; T[w,:,0]=0; q=T[w]; q[:,:,0]=hx+x*c+z*s; q[:,:,2]=hz-x*s+z*c; T[w]=q
class Sc:
    def __init__(s): s.J,s.B,s.nodes,s.mats,s.N,s.M,s.T,s.C,s.U,s.H=rd(); s.T=s.T.copy(); s.C=s.C[:,0].copy(); s.U=s.U.copy(); s.O=np.zeros(len(s.T),np.int8)   # O: 1 — закрытая створка (Shut), 2 — открытая (Ajar)
    def node(s,*a): return np.isin(s.N,[s.nodes.index(q) for q in a])
    def add(s,i,T,U): s.N=np.r_[s.N,s.N[i]]; s.M=np.r_[s.M,s.M[i]]; s.C=np.r_[s.C,s.C[i]]; s.H=np.r_[s.H,s.H[i]]; s.O=np.r_[s.O,s.O[i]]; s.T=np.concatenate([s.T,T]); s.U=np.concatenate([s.U,U])
    def keep(s,k): s.N,s.M,s.T,s.C,s.U,s.H,s.O=[a[k] for a in(s.N,s.M,s.T,s.C,s.U,s.H,s.O)]
def pieces(S,nd,x,y,z,pad=.002):
    """куски узлов nd целиком внутри коробки"""
    w=np.flatnonzero(S.node(*nd)); L=comps(S.T[w],S.M[w]*100+S.N[w]); lo,hi=bbox(S.T[w],L); ok=np.all((lo>=np.array([x[0],y[0],z[0]])-pad)&(hi<=np.array([x[1],y[1],z[1]])+pad),1); return w,L,lo,hi,ok
def shut(S,i):
    """копия закрытой створки: пока комнаты не загружены, двери закрыты"""
    n=len(S.T); S.add(i,S.T[i],S.U[i]); S.O[n:]=1
def cutx(S,i,x0):
    """разрезать треугольники i плоскостью x=x0: новые куски — в конец, старые — долой; номера левых и правых"""
    out=[[],[]]; uv=[[],[]]; src=[[],[]]
    for j in i:
        P=[(S.T[j,k],S.U[j,k]) for k in range(3)]
        for sd,sg in((0,-1),(1,1)):
            Q=[]
            for k in range(3):
                a,b=P[k],P[(k+1)%3]; da,db=sg*(a[0][0]-x0),sg*(b[0][0]-x0)
                if da>=0: Q.append(a)
                if da*db<0: t=da/(da-db); Q.append((a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t))
            for k in range(1,len(Q)-1): out[sd].append([Q[0][0],Q[k][0],Q[k+1][0]]); uv[sd].append([Q[0][1],Q[k][1],Q[k+1][1]]); src[sd].append(j)
    n=len(S.T); r=[]
    for sd in(0,1): S.add(np.array(src[sd]),np.array(out[sd]),np.array(uv[sd])); r.append(np.arange(n,len(S.T))); n=len(S.T)
    S.T[i]=0; return r
def open_doors(S):
    # первый этаж: (ось, середина, стена, ширина, петля, угол) — створка внутри проёма
    F=.72
    for ax,c,wl,w,h,deg in(('x',-3.901,2.4,.99,-4.396,-97),('x',-3.901,-2.4,.99,-4.396,97),('z',-1.787,-4.78,.84,-1.367,92),('z',-4.948,2,1.102,-4.397,-92),('x',3.221,-3,1.189,2.627,-95)):
        a=(c-w/2,c+w/2); b=(wl-.2,wl+.2); q,L,lo,hi,ok=pieces(S,['House_0'],a if ax=='x' else b,(F-.002,F+2.56),b if ax=='x' else a); ok&=(hi[:,1]-lo[:,1]<2.56)&(hi[:,1]>F+.05); t=q[ok[L]]; print('дверь',ax,c,wl,len(t),'треугольников'); assert 60<len(t)<400
        turn(S.T,t,*((h,wl) if ax=='x' else (wl,h)),deg)
    # парадная: две створки внутрь
    q,L,lo,hi,ok=pieces(S,['Facade_0'],(-.852,.852),(F,F+2.59),(6.6,7.1)); ok&=(hi[:,1]>F+.05)&~((hi[:,1]-lo[:,1]<.1)&(hi[:,0]-lo[:,0]>1)); m=(lo[:,0]+hi[:,0])/2
    for sg,deg in((-1,86),(1,-86)): t=q[(ok&(np.sign(m)==sg))[L]]; print('парадная',sg,len(t)); assert len(t)>50; shut(S,t); S.O[t]=2; turn(S.T,t,sg*.85,6.84,deg)
    # в сад и на балкон: стеклянные, режем посередине и открываем наружу
    for nd,X,Y,Z,hx,hz,a in((['Facade_0'],.852,(F-.01,F+3.01),(-7.1,-6.6),.85,-6.87,90),(['House_1'],.762,(4.95,7.87),(6.6,7.05),.757,6.81,90)):
        q,L,lo,hi,ok=pieces(S,nd,(-X,X),Y,Z); yc=(lo[:,1]+hi[:,1])/2; flat=(hi[:,1]-lo[:,1]<.1)&(hi[:,0]-lo[:,0]>1.2); ok&=~(flat&((abs(yc-F)<.07)|(abs(yc-F-3)<.07)))
        if nd==['House_1']: ok&=~((hi[:,0]-lo[:,0]<.06)&(np.maximum(abs(lo[:,0]),abs(hi[:,0]))>.77))
        t=q[ok[L]]; shut(S,t); S.O[t]=2; x=S.T[t][:,:,0]; mid=(x.min(1)<-1e-6)&(x.max(1)>1e-6); l,r=cutx(S,t[mid],0); l=np.r_[t[~mid&(x.mean(1)<0)],l]; r=np.r_[t[~mid&(x.mean(1)>=0)],r]; print('стеклянная',nd,len(l),len(r)); assert len(l)>30
        turn(S.T,l,-hx,hz,a); turn(S.T,r,hx,hz,-a)
    # люк в кухне: крышка вверх
    q,L,lo,hi,ok=pieces(S,['House_0'],(4.15,5.32),(.5,.9),(-5.2,-3.3)); t=q[ok[L]]; print('люк',len(t)); assert len(t)>80; a=np.radians(98); x,y=S.T[t][:,:,0]-5.2,S.T[t][:,:,1]-.72; g=S.T[t]; g[:,:,0]=5.2+x*np.cos(a)+y*np.sin(a); g[:,:,1]=.72-x*np.sin(a)+y*np.cos(a); S.T[t]=g
    # калитка у дома — нараспашку
    q,L,lo,hi,ok=pieces(S,['Garden_Gates'],(12.03,13.32),(.08,2.32),(6.9,7.1)); t=q[ok[L]]; print('калитка',len(t)); assert 600<len(t)<1000; turn(S.T,t,12.07,7.0,82)
    # службы: баня, флигель, прачечная с кладовой — внутрь
    for nm,nd,X,Y,Z,hx,hz,a in(('баня','Bath_0',(10.863,11.987),(.03,2.3),(-45.05,-44.5),10.863,-44.78,93),('флигель','Staff_0',(-20.25,-19.8),(.13,2.3),(4.623,5.764),-20.08,5.763,96),
      ('прачечная','Laundry_0',(15.2,15.75),(.13,2.3),(1.518,2.47),15.48,1.5185,95),('кладовая','Laundry_0',(15.2,15.75),(.13,2.3),(4.756,5.708),15.48,4.7565,95)):
        q,L,lo,hi,ok=pieces(S,[nd],X,Y,Z); ok&=hi[:,1]>.2; t=q[ok[L]]; print(nm,len(t),np.round([lo[ok].min(0),hi[ok].max(0)],2).tolist()); assert 60<len(t)<300; shut(S,t); S.O[t]=2; turn(S.T,t,hx,hz,a)
def fewer(S):
    """второй этаж — весь, до последней грани: simp с нулевым допуском только раздаёт гладкие нормали; яблоки и лепестки в саду — восьмигранники"""
    up=S.node(*IN1); w=np.flatnonzero(up); T,M,N=S.T[w],S.M[w],S.N[w]; L=comps(T,M*100+N+S.O[w].astype(int)*1000000); cl=np.unique(np.round(S.C[w]*255).astype(int),axis=0,return_inverse=True)[1].ravel()
    i,X,U,Nn=simp(T,L,cl,np.zeros(len(T)),S.U[w],S.H[w],grid=50000); a=w[i]; S.add(a,X,U); n=len(S.T); m=n-len(a); S.S=np.zeros((n,3,3)); S.S[m:]=Nn; keep=np.ones(n,bool); keep[w]=False; S.S=S.S[keep]; S.keep(keep); print('второй этаж',len(w),'→',len(a))
    # шарики из 20 граней: у яблок, лепестков и листьев снаружи
    out=S.node(*[q for q in S.nodes if q.startswith(('Garden_','Gazebo','Glass','Bath','Laundry','Staff'))]); w=np.flatnonzero(out); L=comps(S.T[w],S.N[w]*10000+np.unique(np.round(S.C[w]*255).astype(int),axis=0,return_inverse=True)[1].ravel()); s,c=size(S.T[w],L); n=np.bincount(L); lo,hi=bbox(S.T[w],L); ball=(n==20)&(s[:,0]<.2)
    first=np.full(len(n),-1); first[L[::-1]]=w[::-1]; b=np.flatnonzero(ball); O=np.array([[1,0,0],[0,1,0],[-1,0,0],[0,-1,0],[0,0,1],[0,0,-1]],float); Fc=np.array([[0,1,4],[1,2,4],[2,3,4],[3,0,4],[1,0,5],[2,1,5],[3,2,5],[0,3,5]])
    ang=np.random.default_rng(7).random(len(b))*np.pi/2; V=O[None]*np.ones((len(b),1,1)); ca,sa=np.cos(ang)[:,None],np.sin(ang)[:,None]; x,z=V[:,:,0]*ca-V[:,:,2]*sa,V[:,:,0]*sa+V[:,:,2]*ca; V=np.stack([x,V[:,:,1],z],2)*((hi-lo)[b]/2*1.12)[:,None]+((hi+lo)[b]/2)[:,None]; X=V[:,Fc].reshape(-1,3,3); src=np.repeat(first[b],8)
    m=len(S.T); S.add(src,X,np.zeros((len(X),3,2))); S.S=np.concatenate([S.S,np.zeros((len(X),3,3))]); k=np.ones(len(S.T),bool); k[w[ball[L]]]=False; S.S=S.S[k]; S.keep(k); print('шариков',len(b),'было граней',20*len(b),'стало',8*len(b))
# --- картины и карты — на один лист
def sheet(S):
    J,B=S.J,S.B; img={}
    for m in J['materials']:
        t=m['pbrMetallicRoughness'].get('baseColorTexture')
        if t is None: continue
        im=J['images'][J['textures'][t['index']]['source']]; v=J['bufferViews'][im['bufferView']]; o=v.get('byteOffset',0); img[m['name']]=(im['name'],B[o:o+v['byteLength']])
    tile={'wood','silk','fabric','velvet','leather'}; pics=[k for k in img if k not in tile]; W=2048; rows=[]; at={}
    I={k:Image.open(io.BytesIO(img[k][1])).convert('RGB') for k in pics}; use={}
    for k in pics:                                                 # чем больше картина на стене, тем больше точек; сверх того, что в архиве, не растягиваем
        w=(S.M==S.mats.index(k)); U=S.U[w]; T=S.T[w]; e=np.linalg.norm(T[:,1]-T[:,0],axis=1).max(); use[k]=(U.min((0,1)).round(2).tolist(),U.max((0,1)).round(2).tolist(),round(float(e),2))
    up={k for k in pics if S.node(*IN1)[S.M==S.mats.index(k)].any()}; ln=lambda k:{'rug':1024,'moscow':660,'globe':640}.get(k) or max(256,min(860,round((400 if k in up else 230)*use[k][2]))); szs={}      # второй этаж — подробнее
    for k in pics: i=I[k]; q=min(1,ln(k)/max(i.size)); szs[k]=(max(8,round(i.width*q)),max(8,round(i.height*q)))
    free=[(0,0,W,10**6)]; H=0                                       # укладка: каждую — как можно выше, свободные места — прямоугольниками
    for k in sorted(pics,key=lambda k:-szs[k][0]*szs[k][1]):
        w,hh=szs[k][0]+4,szs[k][1]+4; x,y=min((y+hh,x,y) for x,y,X,Y in free if X-x>=w and Y-y>=hh)[1:]; at[k]=(x+2,y+2,w-4,hh-4); H=max(H,y+hh); q=[]
        for a,b,X,Y in free:
            if x>=X or x+w<=a or y>=Y or y+hh<=b: q.append((a,b,X,Y)); continue
            q+=[r for r in((a,b,x,Y),(x+w,b,X,Y),(a,b,X,y),(a,y+hh,X,Y)) if r[2]>r[0] and r[3]>r[1]]
        free=[r for n,r in enumerate(q) if not any((o[0]<=r[0] and o[1]<=r[1] and o[2]>=r[2] and o[3]>=r[3]) and (o!=r or m<n) for m,o in enumerate(q))]
    H=int(np.ceil(H/64)*64); sh=Image.new('RGB',(W,H))
    for k,(x,y,w,h) in at.items(): i=I[k].resize((w,h),Image.LANCZOS); sh.paste(i.resize((w+4,h+4)),(x-2,y-2)); sh.paste(i,(x,y))
    b=io.BytesIO(); sh.save(b,'JPEG',quality=90); print('лист картин',sh.size,len(b.getvalue())//1024,'КБ',{k:v for k,v in use.items() if v[0]!=[0,0] or v[1]!=[1,1]}); return img,at,(W,H),b.getvalue()
# --- материалы и запись
UV2=UVM|{'Garden walk','Paving','Basin pond water'}
def hsva(c):
    c=srgb(c); mx,mn=c.max(1),c.min(1); d=mx-mn; r,g,b=c.T; h=np.where(d<1e-6,0,np.where(mx==r,(60*(g-b)/np.maximum(d,1e-9))%360,np.where(mx==g,60*(b-r)/np.maximum(d,1e-9)+120,60*(r-g)/np.maximum(d,1e-9)+240))); return h,np.where(mx>0,d/np.maximum(mx,1e-9),0),mx
def assign(S):
    nm=np.array(S.mats); T=S.T; n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); a=np.linalg.norm(n,axis=1); ok=a>1e-10; S.keep(ok); S.S=S.S[ok]; T=S.T; n=n[ok]/a[ok][:,None]; a=a[ok]/2; up=n[:,1]
    y0,y1=T[:,:,1].min(1),T[:,:,1].max(1); zc=T[:,:,2].mean(1); xc=T[:,:,0].mean(1); H,Sa,V=hsva(S.C); R=np.full(len(T),'Plain',object); col=S.C.copy(); mt=nm[S.M]; node=np.array(S.nodes)[S.N]
    hexs=np.array([hx(q/255) for q in np.unique(np.round(S.C*255).astype(int),axis=0)]); hexs=hexs[np.unique(np.round(S.C*255).astype(int),axis=0,return_inverse=True)[1].ravel()]
    is_=lambda *q: np.isin(hexs,q); nd=lambda *q: np.isin(node,q); green=(H>58)&(H<165)&(Sa>.22); L=comps(T,S.N*10000+np.unique(hexs,return_inverse=True)[1]); cnt=np.bincount(L); sz,_=size(T,L); ball=(cnt[L]==8)&(sz[L,0]<.26); small=ball|((up>.98)&(sz[L,0]<.14)&(y0>.2))
    def flip(w):                                                   # вывернутая грань: лицом куда надо
        S.T[w]=S.T[w][:,::-1]; S.U[w]=S.U[w][:,::-1]; S.S[w]=-S.S[w][:,::-1]; n[w]=-n[w]
    w=nd('Garden_Parterre')&(up<-.9)&is_('#9fb766')&(y0>.015)&(y1<.03); print('газоны наизнанку',w.sum()); flip(w); up=n[:,1]; T=S.T
    # --- дом внутри и погреб
    ins=S.node(*IN0,*IN1,*VLT)
    MT={'Mineral pigment':'Inside','brass':'brass','gold':'gold','metal':'steel','silk':'silk','velvet':'cloth','fabric':'cloth','leather':'leather','wood':'walnut','stone':'marble','paint':'Paint','glass':'Crystal','window':'panes','Window glass':'panes'}
    for k,v in MT.items(): R[ins&(mt==k)]=v
    R[ins&nd('House_1')&(node=='House_1')&(mt=='metal')]='Iron'
    pic=~np.isin(mt,list(MT)); R[pic]='Gallery'
    # --- фасады и крыши
    f=nd('Facade_0','Facade_1'); R[f&(mt=='Window glass')]='panes'; R[f&(mt=='Window glass')&(y0>3.6)&(zc<-7.05)]='Greenhouse glass'
    w=(R=='panes'); out=np.where(np.abs(n[:,2])>np.abs(n[:,0]),n[:,2]*zc,n[:,0]*xc)<0; w&=out; print('стёкла лицом внутрь',w.sum()); flip(w)      # стекло видно только снаружи
    R[(S.O==2)&(R=='panes')]='Greenhouse glass'
    R[f&is_('#437456')]='Clipped hedge'; R[f&is_('#c72f44','#ef888a')&small]='Meadow flowers'; R[f&is_('#ffc444')]='Red apples'
    R[nd('House_Roof')&is_('#515964','#414d59','#535e66','#485368','#414853','#3b434e')]='House roof'
    for q in('Gazebo_Roof','Staff_Roof','Bath_Roof','Laundry_Roof','Coach_Roof','Stable_Roof','Shed_Roof'): R[nd(q)&(up>.2)]='House roof'
    g=nd('Glass_0','Glass_Roof'); R[g&(mt=='Window glass')]='Greenhouse glass'; R[g&green&(node=='Glass_0')]='Orangery leaves'
    R[is_('#ffc44f','#ffad35','#ffe38c','#ffdc8f','#ffdc8e','#ffdb88','#ffdb87')&((R=='Plain')|(R=='Inside'))]='Lamp glow'      # огоньки свечей и стёкла фонарей светятся сами
    # --- земля
    g=nd('Garden_Ground'); R[g]=None; t=g&(up>.9)&(y1>-.01); R[t&is_('#e6d1a8')]='Garden sand'; R[t&is_('#b49976','#dfc59e','#dbc2a2','#e4caa2','#dfc7a6','#dcc7a9')]='Paving'; R[g&(up>.9)&is_('#d0b38b')&(y0>.02)]='Paving'; R[t&(y1<.03)&is_('#cfb28c','#dbc096','#d0b589','#dec59c')&(a>.004)]='Track'
    g=nd('Garden_Paddock'); R[g&(up>.9)&is_('#d7bb8c')]='Court loam'; R[g&(up>.9)&is_('#e4c699','#cab288','#c3a370')&(y1<.05)]=None
    sh=np.array([str(q).startswith('Garden_') for q in node]); lawn=sh&(up>.9)&(y1<.06); R[sh&(up<.9)&(y1<.03)&~nd('Garden_Ground')&is_('#9fb766')]=None
    R[lawn&is_('#9aad5f','#8ca653','#9fb766')]='Garden turf'; R[lawn&is_('#557632')]='Garden turf'; R[lawn&is_('#869e53','#7c9349')]=None; R[lawn&is_('#e6d1a8','#f1dab5','#f1d8ae','#e5cda6')&~nd('Garden_Ground')]='Garden walk'; R[lawn&is_('#62492e')]='Garden soil'
    R[nd('Garden_Parterre')&is_('#7cada0')]='Basin pond water'
    # --- зелень
    R[sh&is_('#49702e','#537632','#456532','#698745','#5c7c35','#718d3d','#789049','#537638')&~lawn]='Clipped hedge'
    crown=nd('Garden_Orchard','Garden_West_lindens','Garden_East_lindens')&green&~lawn&(R=='Plain'); R[crown]='Lime leaves'
    bush=sh&green&(R=='Plain')&~nd('Garden_Trellis')|nd('Garden_Trellis','Gazebo_0')&green&(cnt[L]==20); R[bush]='Herbs'
    fl=(nd('Garden_Front_roses','Garden_Parterre','Garden_Shade','Garden_Apothecary','Garden_Trellis')&small|nd('Gazebo_0')&ball)&~green&(R=='Plain'); R[fl]='Meadow flowers'
    gd=nd('Garden_Front_roses','Garden_Parterre','Garden_Shade','Garden_Trellis','Gazebo_0')&(R=='Plain')      # розы — лепестками по 1–5 граней, люпины и аптечные цветы — шишечками
    R[gd&(cnt[L]<=5)&is_('#85224b','#8e2247','#9f3563','#b35175','#b42a4b','#bd405c','#c99060','#d08683','#d9556a','#de9d85','#e37c90','#e55569','#e8ac8f','#ed6c89','#fdd1ab','#ff9c98','#ffbec6','#fff2c7')]='Meadow flowers'
    R[gd&(cnt[L]==20)&is_('#8369b5','#957aba','#a98cbb','#b7a3d8')]='Meadow flowers'; R[nd('Garden_Apothecary')&(cnt[L]==20)&is_('#8b9caf','#bd7aca','#ffbd4d')]='Meadow flowers'
    R[nd('Garden_Orchard')&small&~green]='Red apples'
    R[nd('Horses')]='Beasts'
    R[S.node(*[q for q in S.nodes if q.startswith('Garden_')])&green&(R=='Plain')&nd('Garden_Orchard')]='Lime leaves'
    # цвет: у земли — свой, у зелени чуть светлее (рисунок листвы сайта темнит)
    for k in np.unique([q for q in R if q]):
        fix=CLS.get(k,(0,0,None))[2]
        if fix: col[R==k]=lin(fix)
    col[R=='Lime leaves']=np.clip(col[R=='Lime leaves']*1.18,0,1); w=lawn&is_('#557632')&(R=='Garden turf'); col[w]=lin('#5c7d3a'); col[R=='Paving']=S.C[R=='Paving']
    # песок двора — без пола дома (под ним погреб); земля вокруг погреба (Earth) только заслоняет, в файл не идёт
    w=np.flatnonzero(R=='Garden sand'); i=w[0]; R[w]=None; HB=[-7.9,7.9,-6.95,6.95]
    def minus(r,o):
        q=[]; xa,xb=max(r[0],o[0]),min(r[1],o[1])
        if xa>=xb or max(r[2],o[2])>=min(r[3],o[3]): return [r]
        if o[0]>r[0]: q.append([r[0],o[0],r[2],r[3]])
        if o[1]<r[1]: q.append([o[1],r[1],r[2],r[3]])
        if o[2]>r[2]: q.append([xa,xb,r[2],o[2]])
        if o[3]<r[3]: q.append([xa,xb,o[3],r[3]])
        return q
    def sheet_(rs,y): return np.array([t for x0,x1,z0,z1 in rs for t in([[x0,y,z0],[x0,y,z1],[x1,y,z1]],[[x0,y,z0],[x1,y,z1],[x1,y,z0]])],float)
    A=sheet_([q for r in([-40,20,-30,10],[-20,20,-54,-30]) for q in minus(r,HB)],0.); B=sheet_(minus([-140,120,-154,110],HB),-.015); assert abs(np.linalg.norm(np.cross(A[:,1]-A[:,0],A[:,2]-A[:,0]),axis=1).sum()/2-(3360-15.8*13.9))<.01
    for X,k in((A,'Garden sand'),(B,'Earth')):
        m=len(X); S.add(np.full(m,i),X,np.zeros((m,3,2))); S.S=np.concatenate([S.S,np.zeros((m,3,3))]); R=np.r_[R,np.full(m,k,object)]; col=np.concatenate([col,np.tile(lin('#dcc499'),(m,1))]); n=np.concatenate([n,np.tile([0.,1.,0.],(m,1))]); a=np.r_[a,np.linalg.norm(np.cross(X[:,1]-X[:,0],X[:,2]-X[:,0]),axis=1)/2]
    S.O[R=='Earth']=3
    return R,col,n,a,L
def emit(dst,S,R,col,n,names,texs,at=None,WH=None):
    """names: узел → имя узла на выходе; листы земли — по высоте: что выше, то рисуется позже"""
    bufs=[];views=[];accs=[];off=0;mats=[];mi={};imgs=[];tex=[];ti={}
    def put(b,tg=None):
        nonlocal off
        b=b+b'\0'*(-len(b)%4); views.append({'buffer':0,'byteOffset':off,'byteLength':len(b),**({'target':tg} if tg else {})}); bufs.append(b); off+=len(b); return len(views)-1
    def mat(k):
        if k in mi: return mi[k]
        ro,me,_=CLS[k]; d={'name':k,'doubleSided':True,'pbrMetallicRoughness':{'baseColorFactor':[1,1,1,1],'metallicFactor':me,'roughnessFactor':ro}}
        if k=='Lamp glow': d['emissiveFactor']=[.6,.4,.14]
        if k=='Crystal': d['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,.62]; d['alphaMode']='BLEND'
        if k=='panes': d['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,.35]; d['alphaMode']='BLEND'
        if k=='Greenhouse glass': d['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,.24]; d['alphaMode']='BLEND'
        if k in texs:
            iname,b,mime=texs[k]
            if iname not in ti: imgs.append({'name':iname,'mimeType':mime,'bufferView':put(b)}); tex.append({'source':len(imgs)-1}); ti[iname]=len(tex)-1
            d['pbrMetallicRoughness']['baseColorTexture']={'index':ti[iname]}
        mats.append(d); mi[k]=len(mats)-1; return mi[k]
    U=S.U.copy()
    if at:
        nm=np.array(S.mats)[S.M]
        for k,(x,y,w,h) in at.items(): q=nm==k; U[q]=np.stack([(x+np.clip(U[q][...,0],0,1)*w)/WH[0],(y+np.clip(U[q][...,1],0,1)*h)/WH[1]],-1)
    nodes=[];mesh=[];tot=0;out=np.array([names(q) or '' for q in S.nodes],object)[S.N]; out[S.O==1]='Shut'; out[S.O==2]='Ajar'; out[S.O==3]='Earth'
    for name in list(dict.fromkeys(names(q) for q in S.nodes if names(q)))+[q for q in('Shut','Ajar','Earth') if (out==q).any()]:
        prims=[]
        for k in [q for q in dict.fromkeys(R[(out==name)]) if q]:
            w=np.flatnonzero((out==name)&(R==k)); T=S.T[w]
            if k in SHEET or k in('Paving','Garden walk'): o=np.argsort(np.round(T[:,:,1].max(1),4),kind='stable'); w=w[o]; T=T[o]
            tot+=len(w); Ps=T.reshape(-1,3); sm=np.abs(S.S[w]).sum((1,2))>0; Nf=np.repeat(n[w],3,0).reshape(-1,3,3); Nf[sm]=S.S[w][sm]; Ns=Nf.reshape(-1,3); Cs=np.repeat(col[w],3,0); u=None
            if k in UV2: A=np.abs(np.repeat(n[w],3,0)); u=np.stack([np.where(A[:,1]>.5,Ps[:,0],np.where(A[:,0]>A[:,2],Ps[:,2],Ps[:,0])),np.where(A[:,1]>.5,Ps[:,2],Ps[:,1])],1)
            elif k in texs: u=U[w].reshape(-1,2)
            K=np.concatenate([np.round(Ps*50000),np.round(Ns*48),np.round(Cs*4095)]+([np.round(u*1000)] if u is not None else []),1).astype(np.int64); _,f,inv=np.unique(K,axis=0,return_index=True,return_inverse=True); inv=inv.ravel(); Pv=Ps[f].astype(np.float32); at_={}
            accs.append({'bufferView':put(Pv.tobytes(),34962),'componentType':5126,'count':len(Pv),'type':'VEC3','min':[float(x) for x in Pv.min(0)],'max':[float(x) for x in Pv.max(0)]}); at_['POSITION']=len(accs)-1
            if u is not None: accs.append({'bufferView':put(u[f].astype(np.float32).tobytes(),34962),'componentType':5126,'count':len(Pv),'type':'VEC2'}); at_['TEXCOORD_0']=len(accs)-1
            cq=np.concatenate([np.round(np.clip(Cs[f],0,1)*65535).astype(np.uint16),np.full((len(f),1),65535,np.uint16)],1); accs.append({'bufferView':put(cq.tobytes(),34962),'componentType':5123,'normalized':True,'count':len(Pv),'type':'VEC4'}); at_['COLOR_0']=len(accs)-1
            I=inv.astype(np.uint32 if len(Pv)>65535 else np.uint16); accs.append({'bufferView':put(I.tobytes(),34963),'componentType':5125 if I.dtype==np.uint32 else 5123,'count':len(I),'type':'SCALAR'}); prims.append({'attributes':at_,'indices':len(accs)-1,'material':mat(k)})
        mesh.append({'name':name,'primitives':prims}); nodes.append({'name':name,'mesh':len(mesh)-1})
    D={'asset':{'version':'2.0','generator':S.J['asset'].get('generator','')+' · usad'},'scene':0,'scenes':[{'nodes':list(range(len(nodes)))}],'nodes':nodes,'meshes':mesh,'materials':mats,'accessors':accs,'bufferViews':views,'buffers':[{'byteLength':off}],**({'textures':tex,'images':imgs} if imgs else {})}
    j=json.dumps(D,ensure_ascii=False,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); b=b''.join(bufs); open(dst,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(b))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(b),0x004E4942)+b)
    print(dst.split('/')[-1],'треугольников',tot,'узлов',len(nodes),'материалов',len(mats),'%.1f МБ'%((28+len(j)+len(b))/1e6))
# --- рисунок для карты
def plan(dst):
    """Вид сверху: каждому месту — то, что там выше всего; формат — как у остальных дворов (plan2d.py)"""
    import plan2d as P2; from plan2d import plan as flat,enc,tr; from trunks import trees
    J=json.loads(open(dst).read()); KINDS=P2.KINDS=J['kinds']+[k for k in('roofg','roofs','foam','rose','blue') if k not in J['kinds']]; COLS={}; read0=P2.read
    def read_(path):                                              # цвет граней — для цветников
        q=read0(path)
        for x in q[2]: COLS[id(x[3])]=np.asarray(x[4])
        return q
    def petals(T):
        C=COLS.get(id(T)); c=srgb(C.reshape(len(T),-1,C.shape[-1])[:,0,:3]); mx,mn=c.max(1),c.min(1); r,g,b=c.T; up=T[:,:,1].max(1)>.12; pink=up&(r>=mx-1e-6)&(mx-mn>.12)&(b>g*.9); vio=up&(b>=mx-1e-6)&(mx-mn>.12); wh=up&~pink&~vio&(mn>.72)
        return [('rose',pink),('blue',vio),('white',wh),('stone',~pink&~vio&~wh)]
    ROOFG=('Staff_Roof','Laundry_Roof','Bath_Roof','Gazebo_Roof','Glass_Roof'); ROOFR=('Coach_Roof','Stable_Roof','Shed_Roof')
    def kind(f,node,mat,T):
        if mat in('Lime leaves','Red apples','Beasts','Orangery leaves','Earth') or node in('Horses','Carriage','Garden_Orchard','Garden_West_lindens','Garden_East_lindens','Facade_0','Facade_1','Gazebo_0','Coach_0','Stable_0','Shed_0','Laundry_0','Staff_0','Staff_1','Glass_0','Garden_Easel','Garden_Chaise'):
            if node=='Facade_0': y=T[:,:,1].max(1); z=T[:,:,2].mean(1); return [('stone',(np.abs(z)>6.9)&(y<.8))]
            if node=='Gazebo_0': return [('stone',T[:,:,1].max(1)<.4)]
            return None
        if node=='House_Roof': return 'roofs'
        if node in ROOFR: return 'roofr'
        if node=='Glass_Roof': return 'foam'
        if node in ROOFG: return 'roofg'
        if node=='Bath_0': return [('wood',T[:,:,2].mean(1)>-44.75)]
        if node=='Garden_Enclosure': return 'stone'
        if node=='Garden_Gates': return [('stone',T[:,:,1].max(1)>2.2),('fence',T[:,:,1].max(1)<=2.2)] if False else 'fence'
        if node=='Garden_Paddock': return 'court' if mat=='Court loam' else 'fence'
        if node=='Garden_Ground' and mat=='Plain': return None
        if node in('Garden_Parterre','Garden_Front_roses','Garden_Shade','Garden_Apothecary') and mat in('Plain','Meadow flowers'): return petals(T)
        return {'Garden sand':'sand','Garden walk':'sand','Paving':'stone','Track':'sand','Garden turf':'turf','Garden soil':'soil','Herbs':'herb','Meadow flowers':'red','Clipped hedge':'hedge','Basin pond water':'water'}.get(mat,'wood' if node in('Garden_Benches','Garden_Well','Garden_Swing','Garden_Trellis') else 'stone')
    P2.read,P2.kind=read_,kind
    b=[-42,22,-56,12]; im,F=flat('yab0',b,{'fence':.2,'wood':.3,'red':.1,'rose':.06,'blue':.06,'white':.06,'herb':.25,'stone':.35,'water':1,'hedge':.25,'sand':1.2,'court':1.2,'soil':.4,'turf':.6,'track':.8,'foam':1,'roofg':1,'roofr':1,'roofs':1})
    TR=[]
    for n,ty in(('Garden_Orchard',0),('Garden_West_lindens',1),('Garden_East_lindens',1)):
        L,S=trees(OUT+'yab0.glb',n,['Lime leaves'],[],'Plain'); TR+=[(x,z,h,r,ty) for x,z,h,r,fir in L]; print(n,len(L),[tuple(round(float(v),1) for v in q[:4]) for q in L][:4])
    base=np.array([[-400,100],[200,100],[200,-540],[-200,-540],[-200,-300],[-400,-300]])
    J['kinds']=KINDS
    J['m']['dva-yabloka']={'flat':[[KINDS.index('plot'),1,enc(base)]]+[[KINDS.index(n),1 if n in('sand','track','court','soil','turf') else 0]+[enc(r) for r in R] for n,a,R in F],'trees':tr(TR)}
    s=json.dumps(J['m']['dva-yabloka'],separators=(',',':')); print('контуров',len(F),'вершин',sum(len(r) for _,_,R in F for r in R),'деревьев',len(TR),len(s)//1024,'КБ')
    open(dst,'w').write(json.dumps(J,separators=(',',':')))
if __name__=='__main__':
    S=Sc(); open_doors(S); fewer(S); img,at,WH,G_=sheet(S); R,col,n,a,L=assign(S)
    for k in dict.fromkeys(R): w=R==k; print('  %-18s %7d  %9.1f м²  %s'%(k,w.sum(),a[w].sum(),dict(sorted(((S.nodes[i],int(c)) for i,c in zip(*np.unique(S.N[w],return_counts=True))),key=lambda e:-e[1])[:5])))
    TX={'walnut':('wood',img['wood'][1],'image/jpeg'),'silk':('silk',img['silk'][1],'image/jpeg'),'cloth':('weave',img['fabric'][1],'image/jpeg'),'leather':('leather',img['leather'][1],'image/jpeg'),'Gallery':('gallery',G_,'image/jpeg')}
    HOUSE=IN0+IN1+VLT; emit(OUT+'yab1.glb',S,R,col,n,lambda q:'Inside' if q in HOUSE else 'Bath' if q.startswith('Bath') else 'Front' if q in OUTER else 'Garden',TX,at,WH)
    if '--plan' in sys.argv: S.O[S.O<3]=0; emit(OUT+'yab0.glb',S,R,col,n,lambda q: None if q in HOUSE else q,{}); plan(sys.argv[sys.argv.index('--plan')+1])

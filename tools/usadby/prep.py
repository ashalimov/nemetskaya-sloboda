"""Готовит модель архива к сайту: каждому треугольнику — материал по узлу и цвету (земля, газон, листва, цветы, дерево, крыша, вода), чтобы сайт мог положить свою
   траву и песок, а зимой убрать цветы и листья. Геометрия остаётся как в архиве. Дальше — tools/glb_light.js и tools/glb_web.py.
   Правила для каждой модели — в lefort.py, gordon.py и greg.py. Папка с исходными моделями — переменная SRC, рабочая папка — OUT (обе — с «/» на конце):
       SRC=архивы/ OUT=/tmp/usadby/ python3 tools/usadby/lefort.py
       node tools/glb_light.js /tmp/usadby/est1.glb /tmp/usadby/est2.glb docs/lefort-1693/legche-lefort.json
       python3 tools/glb_web.py /tmp/usadby/est2.glb models/lefort-1693.glb.gz 512 --pack
   Рисунок дворов для карты (usadby.json) — plan2d.py, после всех трёх."""
import sys,os,json,struct,io,gzip; import numpy as np
SRC,OUT=os.environ.get('SRC','./'),os.environ.get('OUT','/tmp/usadby/')
# --- чтение glTF
GCT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def load(path):
    b=open(path,'rb').read()
    if b[:2]==b'\x1f\x8b': b=gzip.decompress(b)
    n=struct.unpack('<I',b[12:16])[0]; J=json.loads(b[20:20+n]); B=b[20+n+8:]
    return J,B,len(b)
def acc(J,B,i):
    a=J['accessors'][i]; n=NC[a['type']]; dt=GCT[a['componentType']]
    if 'bufferView' not in a: return np.zeros((a['count'],n),dt)
    v=J['bufferViews'][a['bufferView']]; off=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',0); sz=np.dtype(dt).itemsize*n
    if st and st!=sz:
        raw=np.frombuffer(B,np.uint8,count=st*(a['count']-1)+sz,offset=off)
        out=np.lib.stride_tricks.as_strided(raw,(a['count'],sz),(st,1)).copy().view(dt).reshape(a['count'],n)
    else: out=np.frombuffer(B,dt,count=a['count']*n,offset=off).reshape(a['count'],n)
    if a.get('normalized'):
        out=out.astype(np.float32)/np.iinfo(dt).max
    return out
def mat(n):
    if 'matrix' in n: return np.array(n['matrix'],float).reshape(4,4).T
    M=np.eye(4); s=n.get('scale',[1,1,1]); q=n.get('rotation',[0,0,0,1]); t=n.get('translation',[0,0,0])
    x,y,z,w=q; R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
    M[:3,:3]=R*np.array(s); M[:3,3]=t; return M
def walk(J,B):
    """узлы с мировыми матрицами: (name, node, M, path)"""
    out=[]
    def rec(i,P,path):
        n=J['nodes'][i]; M=P@mat(n); out.append((n.get('name',str(i)),n,M,path))
        for c in n.get('children',[]): rec(c,M,path+[n.get('name',str(i))])
    sc=J['scenes'][J.get('scene',0)]
    for r in sc['nodes']: rec(r,np.eye(4),[])
    return out
class G: load=staticmethod(load); acc=staticmethod(acc); walk=staticmethod(walk)
# --- материалы
srgb=lambda c:np.where(c<=.0031308,c*12.92,1.055*np.maximum(c,1e-9)**(1/2.4)-.055)
lin1=lambda v:v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
lin=lambda h:np.array([lin1(int(h[i:i+2],16)/255) for i in(1,3,5)])
hx=lambda c:'#%02x%02x%02x'%tuple(int(round(v*255)) for v in srgb(np.array(c,float)))
def hsv(c):
    r,g,b=srgb(np.array(c,float)); mx,mn=max(r,g,b),min(r,g,b); d=mx-mn; h=0 if d<1e-6 else (60*((g-b)/d%6) if mx==r else 60*((b-r)/d+2) if mx==g else 60*((r-g)/d+4)); return h,(d/mx if mx else 0),mx
# материал сайта: (шероховатость — у каждого своя, чтобы облегчитель их не слил; металл; постоянный цвет или None — цвет модели)
CLS={'Garden lawn':(.97,0,'#739654'),'Court loam':(.98,0,'#bd9f73'),'Garden sand':(.96,0,'#cdb07c'),'Garden soil':(.965,0,None),'Clipped hedge':(.955,0,'#4a7338'),'Lime leaves':(.95,0,None),'Fir cones':(.945,0,None),
 'Red flowers':(.94,0,'#ffffff'),'Yellow flowers':(.935,0,'#ffffff'),'White flowers':(.93,0,'#ffffff'),'Red apples':(.925,0,None),'Meadow flowers':(.922,0,None),'Herbs':(.92,0,None),'Rushes':(.915,0,None),'Pond water':(.06,0,'#ffffff'),'Lily pads':(.7,0,None),
 'Carpentry':(.84,0,None),'Plain':(.86,0,None),'Red shingles':(.83,0,None),'Stone':(.9,0,None),'Glass':(.18,0,None),'Tiles':(.32,0,None),'Beasts':(.88,0,None),'Swans':(.87,0,None),'Gilt':(.35,.6,None),'Metal':(.4,.5,None),
 'wood':(.78,0,None),'plaster':(.79,0,None),'copper':(.38,.55,None),'labels':(.8,0,None),'panes':(.17,0,None),'glow':(.5,0,None),'Roof boards':(.775,0,None),'Glaze':(.24,0,None),'Garden turf':(.975,0,'#749e49'),'Track':(.985,0,'#b0935f')}
UVM={'Garden lawn','Garden turf','Track','Court loam','Garden sand','Clipped hedge','Lime leaves','Fir cones','Red flowers','Yellow flowers','White flowers','Stone','Pond water'}   # им нужны метры в uv: рисунок кладёт сайт
def read(path):
    J,B,_=G.load(path); out=[]
    for name,n,M,p0 in G.walk(J,B):
        if 'mesh' not in n: continue
        assert np.allclose(M,np.eye(4)),name
        for p in J['meshes'][n['mesh']]['primitives']:
            m=J['materials'][p['material']]; pb=m['pbrMetallicRoughness']; v=G.acc(J,B,p['attributes']['POSITION']).astype(float); i=G.acc(J,B,p['indices']).ravel().reshape(-1,3).astype(int)
            base=np.array(pb.get('baseColorFactor',[1,1,1,1])[:3]); c=(G.acc(J,B,p['attributes']['COLOR_0'])[i[:,0],:3].astype(float) if 'COLOR_0' in p['attributes'] else np.ones((len(i),3)))*base
            uv=G.acc(J,B,p['attributes']['TEXCOORD_0']).astype(float)[i] if 'TEXCOORD_0' in p['attributes'] else None; tx=pb.get('baseColorTexture',{}).get('index')
            out.append((name,m,tx,v[i],c,uv))
    return J,B,out
SHEET={'Court loam','Garden sand','Track','Garden turf','Garden soil'}
def split(L,m):
    """листы земли — кусками не длиннее m метров: им лечь на склон"""
    out=[]
    for T,n,c,uv,tx in L:
        while True:
            e=np.linalg.norm(T-np.roll(T,-1,1),axis=2); k=e.argmax(1); big=e.max(1)>m
            if not big.any(): break
            i=np.arange(len(T))[big]; a,b=T[i,k[i]],T[i,(k[i]+1)%3]; q=(a+b)/2; o=T[i,(k[i]+2)%3]
            T=np.concatenate([T[~big],np.stack([a,q,o],1),np.stack([q,b,o],1)]); n=np.concatenate([n[~big],n[i],n[i]]); c=np.concatenate([c[~big],c[i],c[i]])
        out.append((T,n,c,None,tx))
    return out
def build(src,dst,rule,texs=None,post=None,ren=None,uvs=None,drop=(),cut=0):
    """rule(узел, имя материала, картинка, цвет(лин.), (h,s,v), y0, y1, вверх, t) → маски: список (имя, маска, цвет|None) или имя; None — выбросить. texs — какие картинки взять: имя материала → байты"""
    J,B,P=read(src); out={}; stat={}
    if ren: P=[(ren(q[0]),)+q[1:] for q in P]
    for name,m,tx,T,C,UV in P:
        n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); a=np.linalg.norm(n,axis=1); ok=a>1e-9; T,C,n,a=T[ok],C[ok],n[ok],a[ok]; UV=UV[ok] if UV is not None else None; n=n/a[:,None]
        k=np.round(C*255).astype(int); u,inv=np.unique(k,axis=0,return_inverse=True); inv=inv.ravel()
        for j in range(len(u)):
            w=np.flatnonzero(inv==j); c=C[w[0]]; t=T[w]; r=rule(name,m['name'],tx,c,hsv(c),t[:,:,1].min(1),t[:,:,1].max(1),n[w][:,1],t)
            for nm,mask,col in ([(r,np.ones(len(w),bool),None)] if isinstance(r,str) or r is None else r):
                q=w[mask]
                if not len(q): continue
                stat.setdefault((name,nm),[0,0.]); stat[(name,nm)][0]+=len(q); stat[(name,nm)][1]+=a[q].sum()/2
                if nm is None: continue
                key=nm.split('#')[0]; fix=CLS[key][2]; cc=np.tile(lin(col) if isinstance(col,str) else (col if col is not None else (lin(fix) if fix else c)),(len(q),1))
                uq=UV[q] if UV is not None and nm not in UVM else None; out.setdefault((name,nm),[]).append((T[q],n[q],cc,uvs(m['name'],uq) if uvs and uq is not None else uq,tx))
    if post: out=post(out)
    out={k:(split(v,cut) if cut and k[1] in SHEET else v) for k,v in out.items() if k[1] not in drop}
    bufs=[];views=[];accs=[];off=0;mats=[];mi={};imgs=[];tex=[];ti={}
    def put(b,tg=None):
        nonlocal off
        b=b+b'\0'*(-len(b)%4); views.append({'buffer':0,'byteOffset':off,'byteLength':len(b),**({'target':tg} if tg else {})}); bufs.append(b); off+=len(b); return len(views)-1
    def mat(nm):
        if nm in mi: return mi[nm]
        key=nm.split('#')[0]; ro,me,_=CLS[key]; d={'name':nm if key not in('labels',) else 'labels','doubleSided':True,'pbrMetallicRoughness':{'baseColorFactor':[1,1,1,1],'metallicFactor':me,'roughnessFactor':ro}}
        if key in('Glass','panes'): d['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,.35]; d['alphaMode']='BLEND'
        if key=='glow': d['emissiveFactor']=[.9,.42,.08]
        if key=='labels': d.update(alphaMode='MASK',alphaCutoff=.35)
        if texs and key in texs:
            iname,b,mime=texs[key]
            if iname not in ti: imgs.append({'name':iname,'mimeType':mime,'bufferView':put(b)}); tex.append({'source':len(imgs)-1}); ti[iname]=len(tex)-1
            d['pbrMetallicRoughness']['baseColorTexture']={'index':ti[iname]}
        mats.append(d); mi[nm]=len(mats)-1; return mi[nm]
    nodes=[];mesh=[];tot=0; order=[]
    for (name,nm) in out:
        if name not in order: order.append(name)
    for name in order:
        prims=[]
        for (nn,nm),L in out.items():
            if nn!=name: continue
            key=nm.split('#')[0]; T=np.concatenate([l[0] for l in L]); N=np.concatenate([l[1] for l in L]); C=np.concatenate([l[2] for l in L]); tot+=len(T)
            Ps=T.reshape(-1,3); Ns=np.repeat(N,3,0); Cs=np.repeat(C,3,0)
            if key in UVM:
                A=np.abs(Ns); U=np.stack([np.where(A[:,1]>.5,Ps[:,0],np.where(A[:,0]>A[:,2],Ps[:,2],Ps[:,0])),np.where(A[:,1]>.5,Ps[:,2],Ps[:,1])],1)
            elif all(l[3] is not None for l in L) and texs and key in texs: U=np.concatenate([l[3] for l in L]).reshape(-1,2)
            else: U=None
            K=np.concatenate([np.round(Ps*2000),np.round(Ns*50),np.round(Cs*255)]+([np.round(U*1000)] if U is not None else []),1).astype(np.int64); _,f,inv=np.unique(K,axis=0,return_index=True,return_inverse=True); inv=inv.ravel()
            Pv=Ps[f].astype(np.float32); at={}
            accs.append({'bufferView':put(Pv.tobytes(),34962),'componentType':5126,'count':len(Pv),'type':'VEC3','min':[float(x) for x in Pv.min(0)],'max':[float(x) for x in Pv.max(0)]}); at['POSITION']=len(accs)-1
            if U is not None: accs.append({'bufferView':put(U[f].astype(np.float32).tobytes(),34962),'componentType':5126,'count':len(Pv),'type':'VEC2'}); at['TEXCOORD_0']=len(accs)-1
            cq=np.concatenate([np.round(np.clip(Cs[f],0,1)*255).astype(np.uint8),np.full((len(f),1),255,np.uint8)],1); accs.append({'bufferView':put(cq.tobytes(),34962),'componentType':5121,'normalized':True,'count':len(Pv),'type':'VEC4'}); at['COLOR_0']=len(accs)-1
            I=inv.astype(np.uint32 if len(Pv)>65535 else np.uint16); accs.append({'bufferView':put(I.tobytes(),34963),'componentType':5125 if I.dtype==np.uint32 else 5123,'count':len(I),'type':'SCALAR'}); prims.append({'attributes':at,'indices':len(accs)-1,'material':mat(nm)})
        mesh.append({'name':name,'primitives':prims}); nodes.append({'name':name,'mesh':len(mesh)-1})
    D={'asset':{'version':'2.0','generator':J['asset'].get('generator','')+' · prep.py'},'scene':0,'scenes':[{'nodes':list(range(len(nodes)))}],'nodes':nodes,'meshes':mesh,'materials':mats,'accessors':accs,'bufferViews':views,'buffers':[{'byteLength':off}],**({'textures':tex,'images':imgs} if imgs else {})}
    j=json.dumps(D,ensure_ascii=False,separators=(',',':')).encode(); j+=b' '*(-len(j)%4); b=b''.join(bufs); open(dst,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(b))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(b),0x004E4942)+b)
    print(dst.split('/')[-1],'треугольников',tot,'узлов',len(nodes),'материалов',len(mats),'%.1f МБ'%((28+len(j)+len(b))/1e6)); return stat
def show(stat):
    from collections import defaultdict
    S=defaultdict(list)
    for (n,m),(k,a) in stat.items(): S[n].append((m,k,a))
    for n,l in S.items(): print('  %-24s'%n,'; '.join('%s %d/%.0fм²'%(m,k,a) for m,k,a in sorted(l,key=lambda q:-q[2])))

"""Рисунок дворов для карты: модель сверху, каждому месту — то, что там выше всего (земля, грядка, забор, крыша), контурами в осях модели; деревья — точками.
   Формат — как у park1739.json. python3 plan2d.py → usadby.json"""
import base64; from prep import *; from trunks import trees,prims,comps; import cv2
V=OUT; K=10
KINDS=['plot','sand','track','court','soil','turf','herb','water','stone','wood','fence','hedge','cone','red','yellow','white','roofr','roofw']
ROOF={'est1':('Court_Services','Court_Entry','Home_Roof','Hall_Roof','Home_Porch','Hall_Porch'),'men1':('Park_Gate','Park_Belvedere','Park_Service'),'gord1':('House_Roof','Porch','Gate_rooms','Stables_1','Stables_2','Stables_3','Hayloft','Kitchen','Barn_on_icecellar','Bathhouse','Bath_entry'),'greg1':('Roof','House')}
FENCE={'est1':('Court_Fencing','Court_Paddock'),'men1':('Park_Boundaries','Park_Paddocks'),'gord1':('Palisade','Gates'),'greg1':('Fence',)}
SKIP={'est1':('Garden_Orchard','Court_Watch','Home_Base','Home_Walls','Home_Glass','Home_Partitions','Hall_Foundation','Hall_Facade','Hall_Inside','Hall_Glass','Hall_Feast'),'men1':('Park_Grove',),'gord1':('House_Floor','House_Walls','House_Glass','House_Interior','Garden','Brush','Pond_Rushes'),'greg1':('Shop','Laboratory','Store','Ceiling')}
MAT={'Garden sand':'sand','Track':'track','Court loam':'court','Garden soil':'soil','Garden turf':'turf','Herbs':'herb','Pond water':'water','Stone':'stone','Carpentry':'wood','wood':'wood','Clipped hedge':'hedge','Fir cones':'cone','Red flowers':'red','Yellow flowers':'yellow','White flowers':'white','plaster':'stone'}
def kind(f,node,mat,T):
    if node.startswith(SKIP[f]) or node.startswith(('Park_Animals','Court_Horses','Home_Inside')): return None
    if node.startswith(ROOF[f]): return 'roofw' if f in('gord1','greg1') else 'roofr'
    if node in FENCE[f] and mat not in('Court loam',): return 'fence'
    if node=='Garden_Gallery': return 'hedge' if mat=='Lime leaves' else 'wood'
    if f=='greg1' and node in('Grounds','Garden'):
        if mat in('Lime leaves','Rushes'): return None
        if mat in('wood','Roof boards','Plain'):
            y=T[:,:,1].max(1); return [('roofw',(y>2.6) if node=='Grounds' else np.zeros(len(T),bool)),('wood',y<=2.6 if node=='Grounds' else np.ones(len(T),bool))]
    if f=='greg1' and node=='Site': return 'track' if mat=='Track' else 'stone'
    if mat in('Rushes','Lily pads','Beasts','Swans','Lime leaves'): return None
    return MAT.get(mat,'wood')
def simp(c,e): return cv2.approxPolyDP(c,e*K,True)[:,0,:]
def plan(f,box,amin):
    J,B,P=read(V+f+'.glb'); Q=[]
    for node,m,tx,T,C,UV in P:
        k=kind(f,node,m['name'],T)
        for nm,w in ([(k,np.ones(len(T),bool))] if isinstance(k,str) else k or []):
            if w.any(): Q.append((T[w],np.full(w.sum(),KINDS.index(nm)+1)))
    T=np.concatenate([q[0] for q in Q]); I=np.concatenate([q[1] for q in Q]); o=np.argsort(T[:,:,1].max(1),kind='stable'); T,I=T[o],I[o]
    x0,x1,z0,z1=box; W,H=int((x1-x0)*K),int((z1-z0)*K); im=np.zeros((H,W),np.uint8); p=np.round((T[:,:,[0,2]]-[x0,z0])*K*16-8).astype(np.int32)
    for q,i in zip(p,I): cv2.fillConvexPoly(im,q,int(i),8,4)
    out=[]
    for n,nm in enumerate(KINDS):
        M=(im==n+1).astype(np.uint8)
        if nm in('fence','wood','hedge','roofr','roofw'): M=cv2.morphologyEx(M,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8)); M[(im==KINDS.index('water')+1)]=0
        if nm in('sand','court','track','turf'): M=cv2.morphologyEx(M,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
        cs,h=cv2.findContours(M,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE); 
        if h is None: continue
        for i,c in enumerate(cs):
            if h[0][i][3]>=0: continue
            a=cv2.contourArea(c)/K/K; 
            if a<amin.get(nm,.5): continue
            R=[simp(c,.12)]; j=h[0][i][2]
            while j>=0:
                if cv2.contourArea(cs[j])/K/K>.5: R.append(simp(cs[j],.14))
                j=h[0][j][0]
            R=[r for r in R if len(r)>2]
            if R: out.append((nm,a,[np.round((r+.5)/K*10+[x0*10,z0*10]).astype(int) for r in R]))
    out.sort(key=lambda q:(KINDS.index(q[0]) if q[0] in('sand','track','court','soil','turf','water') else 50+KINDS.index(q[0]),-q[1])); return im,out
def enc(R):
    d=np.diff(R,axis=0,prepend=np.zeros((1,2),int)); return [int(v) for v in d.ravel()]
def tr(L):
    b=b''
    for x,z,h,r,t in sorted(L,key=lambda q:(q[1],q[0])): b+=struct.pack('<hhBBB',int(round(x*10)),int(round(z*10)),min(255,int(round(h*10))),min(255,int(round(r*20))),t)
    return base64.b64encode(b).decode()
if __name__=='__main__':
    COL={'plot':'#b9cd8e','sand':'#f0e1b7','track':'#cfa973','court':'#dcc49b','soil':'#a8825a','turf':'#93b965','herb':'#6f9a4c','water':'#7ba6bb','stone':'#efe5cc','wood':'#a86f3d','fence':'#6b4a2b','hedge':'#3a6b38','cone':'#2f6048','red':'#c8503a','yellow':'#e9b843','white':'#f7f0e2','roofr':'#b0452f','roofw':'#8f7350'}
    S={'lefort-1693':('est1',[-70,70,-58,58]),'zverinec-1694':('men1',[-36,36,-43,43]),'gordon-1694':('gord1',[-97.2,97.2,-50.76,50.76]),'apteka-gregori':('greg1',[-21.34,21.34,-42.67,42.67])}
    D={'v':1,'kinds':KINDS,'m':{}}
    for id_,(f,b) in S.items():
        im,F=plan(f,[b[0]-1,b[1]+1,b[2]-1,b[3]+1],{'fence':.35,'wood':.4,'red':.12,'yellow':.12,'white':.12,'cone':.2,'herb':.3,'stone':.3,'water':1,'hedge':.3,'sand':1.2,'court':1.2,'soil':.6,'turf':.8,'track':1})
        TR=[]; t_=lambda L,ty:[(x,z,h,r,ty if not fir else 3) for x,z,h,r,fir in L]
        if f=='est1': TR=t_(trees(V+'est1.glb','Garden_Orchard',['Lime leaves'])[0],0)
        if f=='men1': TR=t_(trees(V+'men1.glb','Park_Grove',['Lime leaves'],['Fir cones'])[0],1)
        if f=='gord1':
            TR=t_(trees(V+'gord1.glb','Garden',['Lime leaves'])[0],0); P=prims(V+'gord1.glb',['Brush'],['Lime leaves'])[0][2]; l=comps(P); c=np.array([P[l==k].reshape(-1,3)[:,[0,2]].mean(0) for k in np.unique(l)]); used=np.zeros(len(c),bool)
            for i in range(len(c)):                               # кусты: листья ближе 0,8 м — один куст
                if used[i]: continue
                w=(np.hypot(*(c-c[i]).T)<.8)&~used; used|=w; q=c[w].mean(0); TR.append((q[0],q[1],1.6,.85,0))
        if f=='greg1': TR=t_([q for q in trees(V+'greg1.glb','Grounds',['Lime leaves'],[],'wood')[0] if q[2]>3.4]+trees(V+'greg1.glb','Garden',['Lime leaves'],[],'wood')[0],0)
        base=[[int(round(b[i]*10)),int(round(b[j]*10))] for i,j in((0,2),(1,2),(1,3),(0,3))]
        if f=='est1': F.append(('track',273.,[np.array([[-135,570],[-65,570],[-65,966],[-135,966]])]))      # проезд от ворот до улицы: в 3D его рисует земля сайта (courtArea)
        if f=='gord1': F.append(('track',185.,[np.array([[-1280,50],[-972,50],[-972,110],[-1280,110]])]))      # подъезд к воротам
        if f=='greg1': F.append(('court',250.,[np.array([[-180,428],[160,428],[160,515],[-180,515]])]))      # утоптано перед входом: до переулка
        D['m'][id_]={'flat':[[0,1,enc(np.array(base))]]+[[KINDS.index(n),1 if n in('sand','track','court','soil','turf') else 0]+[enc(r) for r in R] for n,a,R in F],'trees':tr(TR)}
        s=json.dumps(D['m'][id_],separators=(',',':')); print(id_,'контуров',len(F),'вершин',sum(len(r) for _,_,R in F for r in R),'деревьев',len(TR),len(s)//1024,'КБ')
        W=int((b[1]-b[0]+2)*K); H=int((b[3]-b[2]+2)*K); pic=np.full((H,W,3),255,np.uint8); hx_=lambda c:tuple(int(c[i:i+2],16) for i in(5,3,1)); pt=lambda r:np.round((np.asarray(r)/10-[b[0]-1,b[2]-1])*K).astype(np.int32)
        cv2.fillPoly(pic,[pt(base)],hx_(COL['plot']))
        for n,a,R in F: cv2.fillPoly(pic,[pt(r) for r in R],hx_(COL[n]))
        for x,z,h,r,t in TR: c=tuple(int(v) for v in pt([[x*10,z*10]])[0]); cv2.circle(pic,c,int(r*K),(60,107,47) if t!=3 else (74,92,42),-1); cv2.circle(pic,c,int(r*K),(40,80,30),1)
        cv2.imwrite(V+'pl_'+id_+'.png',pic)
    json.dump(D,open(OUT+'usadby.json','w'),separators=(',',':')); import os,gzip; print(os.path.getsize(OUT+'usadby.json')//1024,'КБ, gz',len(gzip.compress(open(OUT+'usadby.json','rb').read()))//1024)

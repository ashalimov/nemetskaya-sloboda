"""Дом Лефорта и зверинец: архив Lefort-Yauza → est1.glb и men1.glb. Правила: какой кусок модели — земля, газон, цветы, крыша"""
from prep import *
IN=SRC+'Lefort-Yauza/models/'
green=lambda h:55<h[0]<142 and h[1]>.2
def est(node,mat,tx,c,h,y0,y1,up,t):
    H=hx(c)
    if mat=='Water': return 'Pond water' if H=='#569199' else ('Lily pads' if H in('#94b8a2',) else None)      # тёмные кольца на воде — рисунок ряби, у сайта своя
    if mat=='Glass': return 'Glass'
    if mat=='Tiles': return 'Tiles'
    all_=np.ones(len(t),bool)
    if node=='Court_Ground':
        flat=(up>.9)&(y1<.2)
        if H=='#a5ae58': return 'Garden turf'
        if H=='#ba9b71': return 'Track'
        if green(h):
            if H=='#87a353': return [('Garden lawn',up>.9,None),(None,up<=.9,None)]
            return [(None,flat&(y1<.03),None),('Garden lawn',flat&(y1>=.03),None),('Clipped hedge',~flat,None)]
        if H=='#dbbc8f': return [(None,flat&(y0>.05),None),('Garden sand',flat&(y0<=.05),None),('Stone',~flat,None)]      # верхний овал — та же площадка внутри колеи
        if H=='#c7af87': return [('Garden sand',flat,None),('Stone',~flat,None)]
        if H=='#b69368': return [('Court loam',flat,None),('Stone',~flat,None)]
        if H in('#9b4b38',): return 'Red flowers'
        if H in('#d9893d','#f7d068'): return 'Yellow flowers'
        if H in('#af3535','#ffba6a') and y0.min()>2: return 'Meadow flowers'                 # букет в вазе: зимой его нет
        return 'Carpentry'
    if node=='Garden_Broderie':
        if H=='#769345': return 'Garden turf'
        if H=='#815132': return [('Garden soil',up>.9,None),(None,up<=.9,None)]
        if green(h): return [('Fir cones' if y1.max()>2 and h[0]<142 and H not in('#49753d','#3b6a35') else 'Clipped hedge',all_,None)]
        if H in('#d35c49','#cf5840','#db635c'): return 'Red flowers'
        if H in('#dbaa45','#f4be66','#ba7542'): return 'Yellow flowers'
        if H=='#f7e3b2': return [('White flowers',(y1<.62)|(y0>1.25),None),('Carpentry',(y1>=.62)&(y0<=1.25),None)]
        return 'Stone' if h[1]<.36 else 'Carpentry'
    if node=='Garden_Orchard':
        if green(h): return [('Lime leaves',all_,np.clip(c*1.3,0,1))]
        if h[0]<25 and h[1]>.6 and h[2]>.55 and len(t)>800: return 'Red apples'
        return 'Carpentry'
    if node=='Garden_Gallery': return [('Lime leaves',all_,np.clip(c*1.5,0,1))] if green(h) else 'Carpentry'
    if node.startswith('Garden_PondRim'): return 'Rushes' if green(h) else ('Stone' if H in('#a69575','#ddc799') else 'Carpentry')
    if node.startswith('Court_Horses') or node=='Court_Watch': return 'Beasts'
    if node=='Court_Services' and H=='#dbbc8f' and y1.max()<.2: return [('Garden sand',up>.9,None),(None,up<=.9,None)]      # площадки перед сараями
    if node=='Court_Paddock' and (up>.9).all() and y1.max()<.2: return 'Garden lawn' if green(h) else 'Court loam'
    roof=h[0]<16 and .05<c[0]<.34 and c[0]>c[1]*3
    if node in('Home_Roof','Hall_Roof','Court_Services','Court_Entry','Home_Porch','Hall_Porch') and roof: return 'Red shingles'
    if node.startswith(('Home_Inside','Hall_Inside','Hall_Feast','Hall_Roof_C','Home_Partitions')): return 'Plain'
    return 'Carpentry'
def firs(t):
    """ёлка — ярусы, широкие внизу; круглая крона шире всего посередине"""
    from trunks import comps; l=comps(t); q=np.zeros(len(t),bool)
    for k in np.unique(l):
        v=t[l==k].reshape(-1,3); r=np.hypot(v[:,0]-(v[:,0].min()+v[:,0].max())/2,v[:,2]-(v[:,2].min()+v[:,2].max())/2); y=(v[:,1]-v[:,1].min())/max(np.ptp(v[:,1]),1e-6); q[l==k]=y[r>r.max()*.97].mean()<.25
    return q
def men(node,mat,tx,c,h,y0,y1,up,t):
    H=hx(c); all_=np.ones(len(t),bool)
    if mat=='Water': return 'Pond water'
    if node=='Park_Animals_Swans': return 'Swans'
    if node.startswith('Park_Animals'): return 'Beasts'
    if node=='Park_Ground':
        flat=(up>.9)&(y1<.2)
        if len(t)<=48 and flat.all(): return 'Garden lawn' if green(h) or h[0]>50 else 'Garden sand'
        return [(None,flat,None),('Rushes',~flat,None)]
    if node=='Park_Grove':
        if not green(h): return 'Carpentry'
        r,g,b=c
        if (up>.9).all() and y1.max()<.2: return None                                  # зелёные круги под деревьями: у сайта своя трава
        all_=~((up>.9)&(y1<.2))
        q=firs(t); return [('Fir cones',all_&q,np.clip(c*1.35,0,1)),('Lime leaves',all_&~q,np.clip(c*1.3,0,1))]
    if node=='Park_Details': return 'Rushes' if green(h) else 'Meadow flowers' if y1.max()<.75 and (h[0]>270 or (h[0]>40 and h[2]>.8)) else 'Carpentry'
    if node in('Park_Gate','Park_Belvedere','Park_Service') and h[0]<16 and .05<c[0]<.34 and c[0]>c[1]*3: return 'Red shingles'
    return 'Carpentry'
def area(R): x,z=np.asarray(R).T; return float((x*np.roll(z,-1)-z*np.roll(x,-1)).sum()/2)
def cutout(prims,holes):
    """листы земли без того, что лежит сверху: holes — выпуклые контуры. Режем все треугольники одними и теми же прямыми, чтобы края сошлись"""
    out=[]
    for m,v,n,F,c in prims:
        T=v[F]
        for Q in holes:
            Q=np.asarray(Q,float); sg=np.sign(area(Q)); L=[(Q[i],Q[(i+1)%len(Q)]) for i in range(len(Q))]; lo,hi=Q.min(0)-1,Q.max(0)+1
            near=(T[:,:,0].max(1)>lo[0])&(T[:,:,0].min(1)<hi[0])&(T[:,:,2].max(1)>lo[1])&(T[:,:,2].min(1)<hi[1])
            if not near.any(): continue
            for a,b in L:
                f=lambda p:sg*((b[0]-a[0])*(p[...,2]-a[1])-(b[1]-a[1])*(p[...,0]-a[0]))/np.hypot(*(b-a)); new=[]
                for t in T:
                    d=f(t); d[np.abs(d)<1e-6]=0
                    if d.min()>=0 or d.max()<=0: new.append(t); continue
                    P,M=[],[]
                    for i in range(3):
                        p,q,dp,dq=t[i],t[(i+1)%3],d[i],d[(i+1)%3]
                        if dp>=0: P.append(p)
                        if dp<=0: M.append(p)
                        if dp*dq<0:
                            (x,dx),(y,dy)=sorted([(tuple(p),dp),(tuple(q),dq)]); x=np.array(x)+(np.array(y)-np.array(x))*(dx/(dx-dy)); P.append(x); M.append(x)
                    for R in(P,M): new+=[np.array([R[0],R[i],R[i+1]]) for i in range(1,len(R)-1)]
                T=np.array(new)
            C=T.mean(1); ins_=np.ones(len(T),bool)
            for a,b in L: ins_&=sg*((b[0]-a[0])*(C[:,2]-a[1])-(b[1]-a[1])*(C[:,0]-a[0]))>0
            T=T[~ins_]
        k=len(T); out.append((m,T.reshape(-1,3),np.tile([0.,1.,0.],(k*3,1)),np.arange(k*3).reshape(-1,3),c))
    return out
def ring(out):
    """колея вокруг клумбы: в архиве это овал, а поверх него овал поменьше; оставляем саму полосу"""
    from scipy.spatial import ConvexHull
    J,B,P=read(IN+'Lefort-Estate.glb'); Q=[]
    for name,m,tx,T,C,UV in P:
        if name=='Court_Ground': k=[hx(c)=='#dbbc8f' for c in C]; w=np.array(k)&(T[:,:,1].min(1)>.05); Q.append(T[w][:,:,[0,2]].reshape(-1,2))
    L=out[('Court_Ground','Track')]; T=np.concatenate([l[0] for l in L]); v=T.reshape(-1,3); lo,hi=v[:,[0,2]].min(0),v[:,[0,2]].max(0)
    Q=np.concatenate(Q); Q=Q[((Q>lo)&(Q<hi)).all(1)]; H=Q[ConvexHull(Q).vertices]; print('овал',lo,hi,'внутри',H.min(0),H.max(0)); r=cutout([('t',v,v*0+[0,1,0],np.arange(len(v)).reshape(-1,3),[1,1,1,1])],[H])[0]; T=r[1][r[3]]
    n=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); a=np.linalg.norm(n,axis=1); T=T[a>1e-7]; n=n[a>1e-7]; T=np.where((n[:,1]<0)[:,None,None],T[:,::-1],T); print('колея',a.sum()/2,'м²',len(T)); out[('Court_Ground','Track')]=[(T,np.tile([0.,1,0],(len(T),1)),np.tile(L[0][2][0],(len(T),1)),None,None)]; return out
if __name__=='__main__':
    show(build(IN+'Lefort-Estate.glb',OUT+'est1.glb',est,post=ring,drop=('Garden lawn',),cut=3,ren=lambda n:'Hall_Feast' if n.startswith('Hall_Feast') else n)); show(build(IN+'Lefort-Menagerie.glb',OUT+'men1.glb',men,drop=('Garden lawn',)))

"""Деревья модели: стволы — связные куски дерева от земли, крона — листва, что к ним ближе всего. → [x, z, высота, радиус, порода, цвет]"""
from prep import *; from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components; from scipy.spatial import cKDTree
def comps(T):
    k=np.round(T.reshape(-1,3)*500).astype(np.int64); _,i=np.unique(k,axis=0,return_inverse=True); i=i.ravel().reshape(-1,3); n=i.max()+1
    g=coo_matrix((np.ones(len(i)*2),(np.r_[i[:,0],i[:,1]],np.r_[i[:,1],i[:,2]])),shape=(n,n)); _,l=connected_components(g,False); return l[i[:,0]]
def prims(path,nodes,mats):
    J,B,P=read(path); return [(name,m['name'],T,C) for name,m,tx,T,C,UV in P if name in nodes and m['name'] in mats]
def trees(path,node,leaf,fir=(),trunk='Carpentry',tall=1.0,rmin=.6):
    P=prims(path,[node],[trunk]); T=np.concatenate([p[2] for p in P]); l=comps(T); S=[]
    for k in np.unique(l):
        t=T[l==k].reshape(-1,3); y0,y1=t[:,1].min(),t[:,1].max()
        if y0<.35 and y1>tall: low=t[t[:,1]<y0+.4]; S.append((low[:,0].mean(),low[:,2].mean(),y1,np.ptp(low[:,0]),np.ptp(low[:,2])))
    S=np.array(S); out=[]
    L=[(p[1],p[2],p[3]) for p in prims(path,[node],list(leaf)+list(fir))]; F=np.concatenate([t.mean(1) for _,t,_ in L]); H=np.concatenate([t[:,:,1].max(1) for _,t,_ in L]); f=np.concatenate([np.full(len(t),n in fir) for n,t,_ in L])
    d,i=cKDTree(S[:,:2]).query(F[:,[0,2]])
    for j,s in enumerate(S):
        w=(i==j)&(d<7)
        if w.sum()<12: continue
        out.append((s[0],s[1],float(H[w].max()),max(rmin,float(np.percentile(d[w],93))),bool(f[w].mean()>.5)))
    return out,S

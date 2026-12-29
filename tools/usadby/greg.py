"""Аптека Грегори: архив Gregorius-1739 → greg1.glb. Надписи собраны на один лист, картинки дерева, извёстки и меди — из архива"""
from prep import *; from PIL import Image
IN=SRC+'Gregorius-1739/Gregorius.glb'
green=lambda h:55<h[0]<150 and h[1]>.2
J,B,_=G.load(IN); IMG={}
for im in J['images']: v=J['bufferViews'][im['bufferView']]; o=v.get('byteOffset',0); IMG[im['name']]=B[o:o+v['byteLength']]
# надписи — на один лист
AT={}; W=1024; x=y=0; rows=[]; sheet=Image.new('RGBA',(W,1024),(255,255,255,0))
for k in sorted(q for q in IMG if q.startswith('Ink')):
    i=Image.open(io.BytesIO(IMG[k])).convert('RGBA'); q=1 if k=='Ink_00' else .62; i=i.resize((round(i.size[0]*q),round(i.size[1]*q)),Image.LANCZOS); w,h=i.size
    if x+w+4>W: x=0; y+=94 if y==0 else 72
    a=np.asarray(i).copy(); a[a[...,3]==0]=[255,255,255,0]; sheet.paste(Image.fromarray(a),(x+2,y+2)); AT[k]=(x+2,y+2,w,h); x+=w+6
HH=512; assert y+94<=512; sheet=sheet.crop((0,0,W,HH)); b=io.BytesIO(); sheet.save(b,'PNG',optimize=True); LAB=b.getvalue(); print('лист надписей',sheet.size,len(LAB)//1024,'КБ')
TX={'wood':('wood',IMG['wood'],'image/jpeg'),'Roof boards':('wood',IMG['wood'],'image/jpeg'),'plaster':('lime',IMG['lime'],'image/jpeg'),'copper':('copper',IMG['copper'],'image/jpeg'),'labels':('labels',LAB,'image/png')}
def uvs(m,u):
    if m not in AT: return u
    x,y,w,h=AT[m]; return np.stack([(x+u[...,0]*w)/W,(y+u[...,1]*h)/HH],-1)
MT={m['name']:m for m in J['materials']}
def rule(node,mat,tx,c,h,y0,y1,up,t):
    H=hx(c); all_=np.ones(len(t),bool); m=MT[mat]; pb=m['pbrMetallicRoughness']; flat=(up>.9)&(y1<.2)
    if mat=='Panes': return 'panes'
    if mat.startswith('Ink'): return 'labels'
    if mat=='Lawn': return [('Garden lawn',up>.9,None),(None,up<=.9,None)]
    if node=='Site': return [('Track' if mat=='pigment_9b7958' else 'Plain',up>.5,None),(None,up<=.5,None)]
    if mat=='pigment_806243': return 'Garden soil'
    if tx==0:                                                    # земля двора: основа и пятна поверх неё; пятна убираем — рисунок земли кладёт сайт
        if green(h): return [(None,flat,None),('Rushes',~flat,None)]
        if mat=='pigment_b89a70': return [('Court loam' if node=='Grounds' else 'Garden sand',flat,None),(None,~flat,None)]
        if mat=='pigment_c5aa7b' and node=='Garden': return [('Garden sand',flat,None),(None,~flat,None)]
        return [(None,flat,None),('Plain',~flat,None)]
    if m.get('emissiveFactor'): return 'glow'
    if tx is not None and mat=='lab_copper': return 'copper'
    if tx is not None and MT_T[tx]=='lime': return 'plaster'
    if tx is not None and MT_T[tx]=='wood': return 'Roof boards' if mat.startswith('Wood_roof') or (node=='Grounds' and mat=='pigment_5f483b' and y0.min()>2.5) else 'wood'
    if node in('Grounds','Garden') and green(h): return [('Lime leaves',y1>1.4,np.clip(c*1.15,0,1)),('Herbs',y1<=1.4,None)]
    if node=='Garden' and y1.max()<1.4 and h[1]>.05 and pb.get('metallicFactor',0)==0 and mat not in('pigment_806243',): return 'Herbs'
    if pb.get('metallicFactor',0)>.2: return 'Metal'
    return 'Glaze' if pb.get('roughnessFactor',1)<.45 else 'Plain'
MT_T={i:J['images'][t['source']]['name'] for i,t in enumerate(J['textures'])}
if __name__=='__main__': show(build(IN,OUT+'greg1.glb',rule,texs=TX,uvs=uvs,drop=('Garden lawn',),cut=3))

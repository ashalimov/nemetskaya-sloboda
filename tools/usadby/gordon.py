"""Двор Гордона: архив Gordon-1694 → gord1.glb"""
from prep import *
IN=SRC+'Gordon-1694/01-Model/Gordon-1694.glb'
green=lambda h:55<h[0]<142 and h[1]>.2
def rule(node,mat,tx,c,h,y0,y1,up,t):
    H=hx(c); all_=np.ones(len(t),bool); top=up>.9
    if mat=='Water': return [('Pond water',(up>.9)&(H=='#4d8d90'),None),(None,~((up>.9)&(H=='#4d8d90')),None)]      # мазки ряби — у сайта своя рябь
    if mat=='Glass': return 'Glass'
    if node=='Terrain': return [('Garden lawn' if H=='#8da45a' else 'Court loam' if H=='#c9b581' else 'Garden sand',top,None),(None,~top,None)]
    if node=='Orchard_beds':
        if H in('#78944d','#77924b','#91a45a'): return [('Garden lawn',top,None),(None,~top,None)]
        if H in('#c1af80','#bdad75','#cfbd89'): return [('Garden sand',top,None),(None,~top,None)]
        if H=='#967149': return 'Garden soil'
        return 'Herbs' if green(h) else 'Carpentry'
    if node=='Pond_Bank': return [('Garden soil',top,None),(None,~top,None)]
    if node=='Pond_Rushes': return 'Rushes'
    if node=='Garden': return [('Lime leaves',all_,np.clip(c*1.35,0,1))] if green(h) else 'Carpentry'
    if node=='Brush': return [('Lime leaves',all_,np.clip(c*1.2,0,1))]
    if node=='Yard_Details':
        if green(h): return 'Rushes'
        if H in('#fbda88','#f1e7a5','#d4902a'): return 'Yellow flowers'
        if H=='#cb4f26': return 'Red flowers'
        if H=='#b5996c': return [('Track',top,None),(None,~top,None)]
        return 'Carpentry'
    if node=='House_Interior': return 'Tiles' if c[1]>=c[0]*.97 else 'Plain'
    return 'Carpentry'
if __name__=='__main__': show(build(IN,OUT+'gord1.glb',rule,drop=('Garden lawn',),cut=3))

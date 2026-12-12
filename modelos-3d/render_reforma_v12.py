#!/usr/bin/env python3
"""Render offline v12: rua à noite legível, diner, armas, controles.
Aproximação painter+PIL com os novos parâmetros (fog claro azul,
ambiente alto, exposição 1.32). Sem EGL nesta máquina."""
import numpy as np, trimesh
from PIL import Image, ImageDraw, ImageFont

W,H=1600,900
SKY=np.array([28,46,92.]); FOG=np.array([52,72,122.]); GROUND=np.array([92,138,78.])
ROAD=np.array([104,114,134.]); AMBER=np.array([255,178,84.]); MOON=np.array([190,214,255.])

def font(sz,bold=False):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]:
        try: return ImageFont.truetype(p,sz)
        except: pass
    return ImageFont.load_default()

def project(v,cam,yaw,pitch=0.06,fov=1.05):
    d=v-cam; cy,sy=np.cos(-yaw),np.sin(-yaw)
    x=d[:,0]*cy-d[:,2]*sy; z=d[:,0]*sy+d[:,2]*cy; y=d[:,1]
    cp,sp=np.cos(pitch),np.sin(pitch); y2=y*cp-z*sp; z2=y*sp+z*cp
    ok=z2>0.3; f=(W/2)/np.tan(fov/2)
    return np.stack([W/2+x/np.maximum(z2,.3)*f, H/2-y2/np.maximum(z2,.3)*f],1),z2,ok

def shade(col,n,light=np.array([-.45,.8,-.4])):
    l=np.clip(n@ (light/np.linalg.norm(light)),0,1)
    return np.clip(col*(1.0+0.4*l),0,255)  # ambiente alto v12

def draw_mesh(img,verts,faces,colors,cam,yaw):
    d=ImageDraw.Draw(img,'RGBA')
    pts,depth,ok=project(verts,cam,yaw)
    tri=faces[ok[faces].all(1)]; dep=depth[tri].mean(1)
    order=np.argsort(-dep)
    n=np.cross(verts[tri[:,1]]-verts[tri[:,0]],verts[tri[:,2]]-verts[tri[:,0]])
    ln=np.linalg.norm(n,axis=1,keepdims=True); n=n/np.maximum(ln,1e-9)
    fogf=np.clip(1-np.exp(-(dep*0.0021)**2*8),0,.55)
    for i in order:
        c=shade(colors[tri[i]].mean(0),n[i]); c=c*(1-fogf[i])+FOG*fogf[i]
        d.polygon([tuple(pts[j]) for j in tri[i]],fill=tuple(c.astype(int))+(255,))

def box(cx,cy,cz,w,h,dep,col):
    x,y,z=w/2,h/2,dep/2
    v=np.array([[cx-x,cy-y,cz-z],[cx+x,cy-y,cz-z],[cx+x,cy+y,cz-z],[cx-x,cy+y,cz-z],
                [cx-x,cy-y,cz+z],[cx+x,cy-y,cz+z],[cx+x,cy+y,cz+z],[cx-x,cy+y,cz+z]],float)
    f=np.array([[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[1,5,6],[1,6,2],[2,6,7],[2,7,3],[3,7,4],[3,4,0]])
    return v,f,np.tile(np.array(col,float),(8,1))

def roof(cx,cy,cz,w,h,dep,col):
    x,z=w/2,dep/2
    v=np.array([[cx-x,cy,cz-z],[cx+x,cy,cz-z],[cx+x,cy,cz+z],[cx-x,cy,cz+z],[cx,cy+h,cz-z],[cx,cy+h,cz+z]],float)
    f=np.array([[0,1,4],[3,5,2],[0,4,5],[0,5,3],[1,2,5],[1,5,4]])
    return v,f,np.tile(np.array(col,float),(6,1))

def load_glb(path,height,pos,yaw=0):
    m=trimesh.load(path,force='mesh')
    v=np.array(m.vertices,float); v[:,1]-=v[:,1].min()
    s=height/max(v[:,1].max(),1e-6); v*=s
    cy,sy=np.cos(yaw),np.sin(yaw)
    v=np.stack([v[:,0]*cy-v[:,2]*sy,v[:,1],v[:,0]*sy+v[:,2]*cy],1)+np.array(pos)
    try:
        uv=np.array(m.visual.uv); tex=np.array(m.visual.material.baseColorTexture.convert('RGB'),float)
        px=np.clip((uv[:,0]%1)*(tex.shape[1]-1),0,tex.shape[1]-1).astype(int)
        py=np.clip((1-uv[:,1]%1)*(tex.shape[0]-1),0,tex.shape[0]-1).astype(int)
        col=tex[py,px]
    except Exception:
        col=np.tile(np.array([150,130,110.]),(len(v),1))
    col=np.clip(col*1.25+18,0,255)  # exposição v12
    return v,np.array(m.faces),col

def scene(cam,yaw,houses=True,diner=False):
    img=Image.new('RGB',(W,H),tuple(SKY.astype(int)))
    d=ImageDraw.Draw(img,'RGBA')
    for yy in range(H//2):
        t=yy/(H//2); c=(SKY*(1-t)+FOG*t).astype(int); d.line([(0,yy),(W,yy)],fill=tuple(c))
    d.ellipse([W-330,60,W-230,160],fill=(235,244,255))
    d.ellipse([W-360,40,W-200,180],fill=(190,214,255,50))
    rng=np.random.default_rng(7)
    for _ in range(220):
        x,y=rng.integers(0,W),rng.integers(0,380); d.point((x,y),fill=(255,255,255,180))
    parts=[]
    parts.append(box(0,-.1,-60,300,.2,260,GROUND))
    parts.append(box(0,0,-60,10.5,.12,260,ROAD))
    for i in range(18): parts.append(box(0,.08,20-i*9,.18,.05,3.2,[250,205,90]))
    for side in(-1,1):
        for i in range(6):
            z=8-i*20; x=side*7.5
            parts.append(box(x,2.9,z,.18,5.8,.18,[70,78,90]))
            parts.append(box(x-side*.8,5.8,z,1.7,.14,.3,[70,78,90]))
            parts.append(box(x-side*1.5,5.65,z,.7,.18,.42,AMBER*1.2))
    tints=[[232,222,200],[214,196,168],[240,214,170],[198,220,228],[226,204,186],[238,228,205]]
    if houses:
        for i,(x,z) in enumerate([(-17,-14),(18,-24),(-19,-42),(20,-54),(-18,-72),(19,-86)]):
            w,dep,h=11,10,6.4
            parts.append(box(x,h/2,z,w,h,dep,tints[i%len(tints)]))
            parts.append(roof(x,h,z,w+1.2,2.9,dep+1.2,[128,74,62] if i%2 else [92,104,124]))
            for fx in(-w/3.1,w/3.1):
                for fy in(2.55,5.0):
                    parts.append(box(x+fx,fy,z+(dep/2+.07) if x<0 else z+dep/2+.07,1.05,1.35,.12,[255,244,220]))
                    parts.append(box(x+fx,fy,z+dep/2+.14,.88,1.18,.1,AMBER*1.15))
            parts.append(box(x,1.45,z+dep/2+.08,1.25,2.9,.16,[120,78,48]))
            parts.append(box(x,3.1,z+dep/2+1.8,w*.85,.18,3.6,[96,106,124]))
    if diner:
        parts.append(box(-4,2.9,-26,17,5.8,9,[226,205,178]))
        parts.append(box(-4,6.15,-26,18,.7,10,[168,52,52]))
        for fx in(-10.5,-7.5,-.5,2.5):
            parts.append(box(fx,2.7,-21.4,2.7,2.1,.14,AMBER*1.18))
        parts.append(box(-4,4.55,-20.9,16,.16,2.6,[245,240,230]))
    # postes glow + janelas já emissivas; desenha tudo ordenado por parte
    allv=[];allf=[];allc=[];off=0
    for v,f,c in parts:
        allv.append(v);allf.append(f+off);allc.append(c);off+=len(v)
    draw_mesh(img,np.vstack(allv),np.vstack(allf),np.vstack(allc),cam,yaw)
    d=ImageDraw.Draw(img,'RGBA')
    # halos suaves dos postes (sem bola de luz)
    for side in(-1,1):
        for i in range(6):
            p=np.array([[side*6,5.65,8-i*20]],float); pts,dep,ok=project(p,cam,yaw)
            if ok[0]:
                r=max(14,900/max(dep[0],1)); x,y=pts[0]
                d.ellipse([x-r,y-r*.6,x+r,y+r*.6],fill=(255,190,100,42))
    if diner:
        p=np.array([[-4,7.7,-21]],float); pts,dep,ok=project(p,cam,yaw); x,y=pts[0]
        d.rounded_rectangle([x-330,y-62,x+330,y+62],18,fill=(24,18,34,235),outline=(255,110,140),width=4)
        d.text((x,y-34),"ÚLTIMA PARADA",font=font(58,True),fill=(255,150,175),anchor='mm')
        d.text((x,y+28),"DINER · CAFÉ & ABRIGO",font=font(30,True),fill=(140,230,255),anchor='mm')
    return img

import os
OUT=os.path.expanduser('~/workspace/your_files')
cam=np.array([2.2,2.7,17.]); yaw=np.pi
img=scene(cam,yaw)
v,f,c=load_glb(os.path.expanduser('~/workspace/projects/phantom-highway-hunters/modelos-3d/cacador.glb'),1.86,(0,0,9),yaw=np.pi)
draw_mesh(img,v,f,c,cam,yaw)
v,f,c=load_glb(os.path.expanduser('~/workspace/projects/phantom-highway-hunters/modelos-3d/parceira-colorida.glb'),1.68,(1.5,0,9.4),yaw=np.pi)
draw_mesh(img,v,f,c,cam,yaw)
img.save(f'{OUT}/reforma-rua-noite.png')

img=scene(np.array([7,3.4,2.]),np.pi-.18,houses=False,diner=True)
v,f,c=load_glb(os.path.expanduser('~/workspace/projects/phantom-highway-hunters/modelos-3d/cacador.glb'),1.86,(2.5,0,-8),yaw=np.pi)
draw_mesh(img,v,f,c,np.array([7,3.4,2.]),np.pi-.18)
img.save(f'{OUT}/reforma-diner.png')

# armas: silhuetas grandes e legíveis (escala v12 x1.38)
img=Image.new('RGB',(W,H),(38,52,84)); d=ImageDraw.Draw(img,'RGBA')
d.rectangle([0,640,W,H],fill=(62,96,58))
names=['SAL\nespingarda','FERRO\nrevólver','PRATA\nfaca','ESTACA\nmadeira','ÁGUA BENTA\nfrasco']
for i,name in enumerate(names):
    x=170+i*315; y=430
    v,f,c=load_glb(os.path.expanduser('~/workspace/projects/phantom-highway-hunters/modelos-3d/cacador.glb'),2.5,(0,0,0),yaw=.5)
    # desenha caçador pequeno via projeção manual simples: usa cena vazia
    if i==0: # espingarda
        d.line([(x-130,y+30),(x+150,y-40)],fill=(70,46,28),width=34); d.line([(x-40,y+8),(x+170,y-48)],fill=(40,44,52),width=17)
    elif i==1:
        d.line([(x-20,y+70),(x-55,y+150)],fill=(120,78,48),width=30); d.line([(x-30,y+40),(x+130,y+10)],fill=(190,200,212),width=24); d.ellipse([x-55,y+15,x+15,y+85],fill=(120,130,145))
    elif i==2:
        d.polygon([(x-40,y+90),(x+150,y-90),(x+170,y-110),(x-10,y+70)],fill=(225,235,245)); d.line([(x-90,y+130),(x-35,y+85)],fill=(60,42,30),width=28); d.line([(x-55,y+55),(x-5,y+105)],fill=(250,190,80),width=14)
    elif i==3:
        d.polygon([(x-110,y+120),(x+120,y-80),(x+155,y-105),(x-70,y+95)],fill=(190,140,88)); d.line([(x-60,y+80),(x-35,y+55)],fill=(245,238,220),width=12)
    else:
        d.rounded_rectangle([x-62,y-30,x+62,y+150],34,fill=(120,200,235,220),outline=(235,250,255),width=5)
        d.rectangle([x-22,y-85,x+22,y-28],fill=(120,200,235)); d.rectangle([x-28,y-105,x+28,y-82],fill=(190,150,95))
        d.rectangle([x-8,y+25,x+8,y+95],fill=(190,45,45)); d.rectangle([x-32,y+48,x+32,y+64],fill=(190,45,45))
    d.multiline_text((x,760),name,font=font(34,True),fill=(255,255,255),anchor='mm',align='center')
d.text((W/2,70),'As 5 armas na mão — maiores e legíveis',font=font(46,True),fill=(255,255,255),anchor='mm')
img.save(f'{OUT}/reforma-armas.png')

# controles sobre a rua
img=Image.open(f'{OUT}/reforma-rua-noite.png').convert('RGBA'); d=ImageDraw.Draw(img,'RGBA')
def btn(x,y,r,label,fill=(10,16,28,120)):
    d.ellipse([x-r,y-r,x+r,y+r],fill=fill,outline=(255,255,255,170),width=3)
    d.multiline_text((x,y),label,font=font(24,True),fill=(255,255,255),anchor='mm',align='center')
d.ellipse([60,610,260,810],fill=(10,16,28,100),outline=(255,255,255,150),width=3)
d.ellipse([120,670,200,750],fill=(255,255,255,215))
d.text((160,845),'ANDAR',font=font(24,True),fill=(255,255,255),anchor='mm')
btn(1450,720,78,'ATIRAR',(180,40,40,150)); btn(1300,790,56,'PULAR'); btn(1310,640,56,'ARMA')
btn(1170,720,44,'LANTERNA'); btn(1450,545,44,'RECARGA'); btn(1180,560,62,'AÇÃO')
for i,lab in enumerate(['CÂMERA','DIÁRIO','PAUSA','SOM']):
    btn(760+i*120,70,42,lab)
for i in range(5):
    x=620+i*92; d.rounded_rectangle([x,800,x+76,876],12,fill=(10,16,28,150),outline=(255,205,90) if i==0 else (255,255,255,140),width=4)
    d.text((x+38,838),str(i+1),font=font(34,True),fill=(255,255,255),anchor='mm')
img.convert('RGB').save(f'{OUT}/reforma-controles.png')
print('renders ok')

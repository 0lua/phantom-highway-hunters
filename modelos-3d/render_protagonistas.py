#!/usr/bin/env python3
"""Provas visuais offline da rodada de animação/lanterna/câmeras.

Sem EGL nesta máquina: rasterização por software (painter + PIL) com os
modelos GLB reais e a MESMA matemática do jogo:
- skinWeights/applyPose de src/game/scene/glb/skin.ts (armness por
  elipse do tronco, pivôs shoulder .15H/elbow .18H, gaitAmp .57 andando);
- poses CARRY/POSES de Player.tsx (espingarda porte baixo e mira);
- parceira com pernas refeitas (legs.ts via node) + armSwing/armSpread;
- lanterna de Scene.tsx: centro quente 150/decay1.65/ângulo.36 +
  spill 42/decay1.45/ângulo.68, origem à frente, alvo na mira;
- viewmodel de primeira pessoa (braços + espingarda) e mira travada.

Saídas em ~/workspace/your_files/: cacador-andando.png,
parceira-andando.png, cena-lanterna.png, primeira-pessoa-arma.png,
terceira-travado-mira.png. Uso: python3 modelos-3d/render_protagonistas.py
"""
import io, json, struct, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = '/home/hatch/workspace/your_files'
BONES = ['hips','torso','chest','neck','head','shoulderL','elbowL',
         'shoulderR','elbowR','thighL','shinL','thighR','shinR']
PARENT = {'hips':None,'torso':'hips','chest':'torso','neck':'chest','head':'neck',
          'shoulderL':'chest','elbowL':'shoulderL','shoulderR':'chest','elbowR':'shoulderR',
          'thighL':'hips','shinL':'thighL','thighR':'hips','shinR':'thighR'}

# ---------------- GLB mínimo (sem meshopt: usa os .glb fonte) ----------------
CT = {5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def load_glb(path):
    d = open(path,'rb').read(); ln = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20+ln]); off = 20+ln
    bln = struct.unpack('<I', d[off:off+4])[0]; buf = d[off+8:off+8+bln]
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        arr = np.frombuffer(buf, dtype=CT[a['componentType']],
                            count=a['count']*NC[a['type']],
                            offset=bv.get('byteOffset',0)+a.get('byteOffset',0))
        return arr.reshape(-1, NC[a['type']])
    parts = []
    def mat(node):
        m = np.eye(4)
        if 'matrix' in node: return np.array(node['matrix']).reshape(4,4).T
        t = node.get('translation',[0,0,0]); r = node.get('rotation',[0,0,0,1])
        s = node.get('scale',[1,1,1]); x,y,z,w = r
        R = np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                      [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                      [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
        m[:3,:3] = R@np.diag(s); m[:3,3] = t; return m
    def walk(ni, parent):
        node = j['nodes'][ni]; m = parent@mat(node)
        if 'mesh' in node:
            for p in j['meshes'][node['mesh']]['primitives']:
                v = acc(p['attributes']['POSITION']).astype(float)
                v = (m[:3,:3]@v.T).T + m[:3,3]
                f = acc(p['indices']).reshape(-1,3).astype(int)
                uv = acc(p['attributes']['TEXCOORD_0']).astype(float)
                tex = None
                matj = j['materials'][p['material']] if 'material' in p else {}
                ti = matj.get('pbrMetallicRoughness',{}).get('baseColorTexture',{}).get('index')
                if ti is not None:
                    tj = j['textures'][ti]
                    src = tj.get('source', tj.get('extensions',{}).get('EXT_texture_webp',{}).get('source'))
                    img = j['images'][src]; bv = j['bufferViews'][img['bufferView']]
                    raw = buf[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']]
                    tex = np.asarray(Image.open(io.BytesIO(raw)).convert('RGB'), float)
                parts.append((v,f,uv,tex))
        for c in node.get('children',[]): walk(c,m)
    for ni in j['scenes'][j.get('scene',0)]['nodes']: walk(ni, np.eye(4))
    return parts

def normalized(path, H):
    parts = load_glb(path); allv = np.vstack([p[0] for p in parts])
    mn, mx = allv.min(0), allv.max(0); s = H/(mx[1]-mn[1])
    off = np.array([(mn[0]+mx[0])/2, mn[1], (mn[2]+mx[2])/2])
    return [((v-off)*s, f, uv, tex) for v,f,uv,tex in parts]

def decimate(v,f,uv,cell):
    key = np.round(v/cell).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    nv = np.zeros((inv.max()+1,3)); cnt = np.bincount(inv).astype(float)
    for c in range(3): nv[:,c] = np.bincount(inv, weights=v[:,c])/cnt
    first = np.full(inv.max()+1,-1)
    for i,k in enumerate(inv):
        if first[k] < 0: first[k] = i
    nf = inv[f]
    keep = (nf[:,0]!=nf[:,1])&(nf[:,1]!=nf[:,2])&(nf[:,0]!=nf[:,2])
    return nv, nf[keep], uv[first]

def tex_colors(uv, tex):
    if tex is None: return np.tile(np.array([180.,180,180]),(len(uv),1))
    tx = np.clip((uv[:,0]%1)*(tex.shape[1]-1),0,tex.shape[1]-1).astype(int)
    ty = np.clip((uv[:,1]%1)*(tex.shape[0]-1),0,tex.shape[0]-1).astype(int)  # glTF: origem topo-esquerda
    return tex[ty,tx]

# ---------------- skin.ts (porta fiel) ----------------
def sstep(a,b,v):
    t = np.clip((v-a)/(b-a),0,1); return t*t*(3-2*t)
def skin_weights(x,y,z,H):
    t = y/H; ax = np.abs(x)/H
    side_r = sstep(-.015,.015,x/H); side_l = 1-side_r
    center = 1-sstep(.05,.13,ax)
    ellipse = np.hypot(x/(.102*H), z/(.078*H))
    arm_body = (sstep(.07,.17,ax)*sstep(.85,1.9,ellipse)
                *sstep(.43,.51,t)*(1-sstep(.84,.905,t)))
    hand = (sstep(.055,.105,ax)*(1-sstep(.20,.26,ax))
            *sstep(.42,.48,t)*(1-sstep(.60,.66,t))*sstep(-.01,.05,z/H))
    armness = np.maximum(arm_body, hand*.85)
    fore = np.maximum(sstep(.68,.57,t), sstep(.34,.44,ax)); upper = 1-fore
    legness = 1-sstep(.45,.55,t); thigh_band = sstep(.20,.30,t); shin_band = 1-thigh_band
    def band(tt,a,b,c,d): return sstep(a,b,tt)*(1-sstep(c,d,tt))
    scores = {
      'hips': band(t,.34,.46,.58,.68)*(.35+.65*center)+legness*center*.9,
      'torso': band(t,.52,.60,.68,.76), 'chest': band(t,.64,.72,.80,.87),
      'neck': band(t,.79,.83,.86,.90)*(.25+.75*center),
      'head': sstep(.845,.885,t)*(.2+.8*np.maximum(center,1-armness)),
      'shoulderL': armness*upper*side_l*2.1, 'elbowL': armness*fore*side_l*2.1,
      'shoulderR': armness*upper*side_r*2.1, 'elbowR': armness*fore*side_r*2.1,
      'thighL': legness*thigh_band*side_l*(1-center*.55)*1.5,
      'shinL': legness*shin_band*side_l*(1-center*.55)*1.5,
      'thighR': legness*thigh_band*side_r*(1-center*.55)*1.5,
      'shinR': legness*shin_band*side_r*(1-center*.55)*1.5}
    td = (1-armness*.92)*(1-legness*(1-center)*.8)
    scores['torso'] *= td; scores['chest'] *= (1-armness*.92)
    scores['neck'] *= (1-armness*.75); scores['head'] *= (1-armness*.55)
    scores['hips'] *= (1-armness*.6)
    mat = np.stack([scores[b] for b in BONES],1); mat[mat<=1e-6] = 0
    idx = np.argsort(-mat,1)[:,:4]; w = np.take_along_axis(mat,idx,1)
    return idx, w/np.maximum(w.sum(1,keepdims=True),1e-9)

def rot(x,y,z):
    cx,cy,cz = np.cos([x,y,z]); sx,sy,sz = np.sin([x,y,z])
    rx = np.array([[1,0,0],[0,cx,-sx],[0,sx,cx]])
    ry = np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])
    rz = np.array([[cz,-sz,0],[sz,cz,0],[0,0,1]])
    return rx@ry@rz

def pose_rots(phase,amp,soft=1.0,leg_soft=1.0,lean=0.0,twist=0.0,
              armR=None,armL=None,arm_swing=1.0,spread=0.0,head_yaw=0.0):
    """applyPose (skin.ts) p/ os parâmetros dos protagonistas."""
    swing = np.sin(phase)*amp; r = {}
    r['hips'] = (lean*.35, swing*.09, swing*.055)
    r['torso'] = (lean*.65, twist-swing*.11, 0)
    r['chest'] = (lean*.45, twist*.6-swing*.075, 0)
    r['neck'] = (-lean*.5, head_yaw*.4, 0)
    r['head'] = (-lean*.55, head_yaw*.8, swing*.03)
    for side,sh,el,expl in [(-1,'shoulderL','elbowL',armL),(1,'shoulderR','elbowR',armR)]:
        if expl: r[sh] = (expl[0],0,expl[1]); r[el] = (expl[2],0,0); continue
        arm_sw = (-swing if side<0 else swing)*.58*soft*arm_swing
        r[sh] = (arm_sw, 0, side*(.08+spread*.55))
        r[el] = (-.16*soft - amp*soft*max(0, swing if side<0 else -swing)*.3, 0, 0)
    for side,th,sh in [(-1,'thighL','shinL'),(1,'thighR','shinR')]:
        r[th] = ((swing if side<0 else -swing)*.62*leg_soft, 0, side*.02)
        r[sh] = (max(0,np.sin(phase-.7+(0 if side<0 else np.pi)))*.8*amp*leg_soft+.04, 0, 0)
    hips_dy = abs(np.cos(phase))*.035*amp
    hips_dx = swing*.018
    return r, hips_dy, hips_dx

def bone_mats(rots,H,legx=.09,hips_dy=0.0,hips_dx=0.0):
    rest_d = {'hips':(0,.52,0),'torso':(0,.62,0),'chest':(0,.74,0),'neck':(0,.84,0),
              'head':(0,.87,0),'shoulderL':(-.15,.82,0),'elbowL':(-.18,.62,0),
              'shoulderR':(.15,.82,0),'elbowR':(.18,.62,0),
              'thighL':(-legx,.52,0),'shinL':(-legx,.28,0),
              'thighR':(legx,.52,0),'shinR':(legx,.28,0)}
    rest = {b: np.array(v)*H for b,v in rest_d.items()}
    world, skin = {}, {}
    for b in BONES:
        parent = PARENT[b]
        local = rest[b]-(rest[parent] if parent else 0)
        if b == 'hips': local = np.array([hips_dx*H, rest[b][1]+hips_dy*H, 0.0])
        m = np.eye(4); m[:3,:3] = rot(*rots.get(b,(0,0,0))); m[:3,3] = local
        world[b] = (world[parent]@m) if parent else m
        rm = np.eye(4); rm[:3,3] = rest[b]
        skin[b] = world[b]@np.linalg.inv(rm)
    return np.stack([skin[b] for b in BONES]), world

def apply_skin(v,idx,w,mats):
    vh = np.concatenate([v,np.ones((len(v),1))],1); out = np.zeros_like(v)
    for k in range(4):
        out += np.einsum('nij,nj->ni', mats[idx[:,k]], vh)[:,:3]*w[:,k:k+1]
    return out

def actor_parts(path,H,cell=.009,crop_legs=False):
    parts = []
    for v,f,uv,tex in normalized(path,H):
        v,f,uv = decimate(v,f,uv,cell)
        if crop_legs:
            cent = v[f].mean(1)
            keep = ~((v[f][:,:,1].min(1)<.47*H)&(np.abs(cent[:,0])<.135*H))
            f = f[keep]
        idx,w = skin_weights(v[:,0],v[:,1],v[:,2],H)
        parts.append((v,f,tex_colors(uv,tex),idx,w))
    return parts

def legs_part():
    js = """import { buildLegsGeometry } from './src/game/scene/glb/legs.ts';
const g=buildLegsGeometry(1.68);
console.log(JSON.stringify({positions:Array.from(g.positions),colors:Array.from(g.colors),
skinIndex:Array.from(g.skinIndex),skinWeight:Array.from(g.skinWeight),index:Array.from(g.index)}));"""
    out = subprocess.run(['node','--input-type=module','-e',js],capture_output=True,text=True,check=True)
    g = json.loads(out.stdout)
    return (np.array(g['positions']).reshape(-1,3), np.array(g['index']).reshape(-1,3),
            np.array(g['colors']).reshape(-1,3)*255,
            np.array(g['skinIndex']).reshape(-1,4), np.array(g['skinWeight']).reshape(-1,4))

def posed(parts,rots,H,legx=.09,dy=0.0,dx=0.0):
    mats,world = bone_mats(rots,H,legx,dy,dx)
    return [(apply_skin(v,idx,w,mats),f,c) for v,f,c,idx,w in parts], world

# ---------------- primitivas p/ arma/viewmodel/cenário ----------------
def box(center,size,color,mat=None):
    c = np.array(center,float); s = np.array(size,float)/2
    v = np.array([[c[0]+dx,c[1]+dy,c[2]+dz] for dx in(-s[0],s[0])
                  for dy in(-s[1],s[1]) for dz in(-s[2],s[2])],float)
    if mat is not None: v = (mat[:3,:3]@v.T).T + mat[:3,3]
    f = np.array([[0,4,5],[0,5,1],[2,3,7],[2,7,6],[1,5,7],[1,7,3],
                  [0,2,6],[0,6,4],[0,1,3],[0,3,2],[4,6,7],[4,7,5]])
    return (v,f,np.tile(np.array(color,float),(8,1)))

def tube_part(p0,p1,r0,r1,color,seg=10):
    p0,p1 = np.array(p0,float), np.array(p1,float)
    axis = p1-p0; axis /= np.linalg.norm(axis)
    side = np.cross(axis,[0,1,0])
    if np.linalg.norm(side) < .1: side = np.cross(axis,[1,0,0])
    side /= np.linalg.norm(side); up = np.cross(axis,side)
    vs = []
    for c,r in [(p0,r0),(p1,r1)]:
        for i in range(seg):
            a = i/seg*2*np.pi
            vs.append(c + (side*np.cos(a)+up*np.sin(a))*r)
    vs = np.array(vs); fs = []
    for i in range(seg):
        a,b = i,(i+1)%seg
        fs += [[a,b,seg+b],[a,seg+b,seg+a]]
    return (vs,np.array(fs),np.tile(np.array(color,float),(len(vs),1)))

def shotgun_parts(world,socket_off,hand_rot):
    m = np.eye(4); m[:3,3] = socket_off
    base = world['elbowR']@m
    hm = np.eye(4); hm[:3,:3] = rot(*hand_rot); hm[:3,3] = [0,-.035,.01]
    base = base@hm
    return [box([0,.03,.38],[.035,.035,.62],[52,54,60],base),
            box([0,-.01,.30],[.058,.062,.26],[150,92,50],base),
            box([0,0,.02],[.056,.086,.22],[58,58,66],base),
            box([0,-.07,-.22],[.046,.11,.30],[165,105,58],base)]

# ---------------- render ortográfico (personagens) ----------------
def render_ortho(parts,W=540,Hh=840,scale=405,yaw=0.0,label='',bg=(34,38,52)):
    img = Image.new('RGB',(W,Hh),bg); d = ImageDraw.Draw(img)
    gy = Hh-42
    d.rectangle([0,gy,W,Hh],fill=(48,50,62)); d.line([(0,gy),(W,gy)],fill=(120,124,140))
    cy,sy = np.cos(yaw),np.sin(yaw)
    light = np.array([.45,.75,.65]); light /= np.linalg.norm(light)
    deps,pxs,cols = [],[],[]
    for v,f,c in parts:
        pv = v.copy()
        pv[:,0] = v[:,0]*cy+v[:,2]*sy; pv[:,2] = -v[:,0]*sy+v[:,2]*cy
        a,b,cc = pv[f[:,0]],pv[f[:,1]],pv[f[:,2]]
        n = np.cross(b-a,cc-a); n /= np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
        facing = n[:,2] > 0; f2,n = f[facing],n[facing]
        shade = .58+.62*np.abs(n@light)
        cols.append(np.clip(c[f2].mean(1)*shade[:,None],0,255).astype(int))
        deps.append(pv[f2,2].mean(1))
        pxs.append(np.stack([W/2+pv[f2,0]*scale, gy-pv[f2,1]*scale],2))
    dep = np.concatenate(deps); px = np.concatenate(pxs); col = np.concatenate(cols)
    for i in np.argsort(dep):
        d.polygon([tuple(p) for p in px[i]], fill=tuple(col[i]))
    d.text((14,12),label,fill=(235,238,245))
    return img

def sheet(panels,cols,path):
    rows = int(np.ceil(len(panels)/cols))
    w,h = panels[0].size
    img = Image.new('RGB',(w*cols,h*rows),(34,38,52))
    for i,p in enumerate(panels): img.paste(p,(w*(i%cols),h*(i//cols)))
    img.save(path); print('salvo',path,img.size)

# ---------------- cena noturna em perspectiva ----------------
def spot_light(p, normal, origin, direction):
    """Lanterna do jogo: centro quente + spill (Scene.tsx)."""
    total = 0.0
    for intensity,decay,angle,pen in [(150,1.65,.36,.55),(42,1.45,.68,.95)]:
        to = p-origin; dist = np.linalg.norm(to,axis=1)
        cosang = (to@direction)/np.maximum(dist,1e-6)
        inner = np.cos(angle*(1-pen)); outer = np.cos(angle)
        cone = np.clip((cosang-outer)/max(inner-outer,1e-6),0,1)
        cone = cone*cone*(3-2*cone)
        ndl = np.maximum(0, normal@(-to/np.maximum(dist,1e-6)[:,None].repeat(3,1)).diagonal()) \
            if False else np.maximum(0, np.einsum('ij,ij->i', normal, -to/np.maximum(dist,1e-6)[:,None]))
        total = total + intensity/np.power(np.maximum(dist,.4),decay)*cone*ndl
    return total

def render_scene(W,Hh,cam_pos,cam_yaw,cam_pitch,actors,extra_parts,label,
                 lamp_origin,lamp_dir,crosshair=False):
    """actors/extra: lista de (v,f,c) em coords de mundo. Frente = +Z local;
    mundo: jogador na origem olhando +Z (estrada recua p/ +Z)."""
    img = Image.new('RGB',(W,Hh),(6,10,24)); d = ImageDraw.Draw(img)
    # céu/lua/estrelas
    rng = np.random.default_rng(7)
    for _ in range(300):
        d.point((rng.uniform(0,W),rng.uniform(0,Hh*.45)),fill=(190,205,235))
    d.ellipse([W-150,36,W-106,80],fill=(228,238,252))
    focal = W*.92
    fwd = np.array([np.sin(cam_yaw)*np.cos(cam_pitch),-np.sin(cam_pitch),
                    np.cos(cam_yaw)*np.cos(cam_pitch)])
    right = np.cross(fwd,[0,1,0]); right /= np.linalg.norm(right)
    up = np.cross(right,fwd)
    tris = []
    moon_dir = np.array([-.45,.75,-.5]); moon_dir /= np.linalg.norm(moon_dir)
    fog = np.array([10,18,38],float)
    for v,f,c in actors+extra_parts:
        rel = v-cam_pos
        cz = rel@fwd; cx = rel@right; cyy = rel@up
        ok = cz > .18
        if ok.sum() < 3: continue
        a,b,cc = v[f[:,0]],v[f[:,1]],v[f[:,2]]
        n = np.cross(b-a,cc-a); n /= np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
        cent = (a+b+cc)/3
        face_ok = ok[f].all(1)
        f2,n2,cent2 = f[face_ok],n[face_ok],cent[face_ok]
        if len(f2)==0: continue
        # luz da lua + ambiente + lanterna (ACES aprox. via 1-exp)
        base = .16+.34*np.maximum(0,n2@moon_dir)
        lamp = spot_light(cent2,n2,lamp_origin,lamp_dir) if lamp_origin is not None else 0
        shade = base+lamp
        col = c[f2].mean(1)*(1-np.exp(-shade[:,None]*1.15))
        col += np.array([255,214,160])*np.minimum(lamp,1.6)[:,None]*.16
        dist = np.linalg.norm(cent2-cam_pos,axis=1)
        fogf = 1-np.exp(-(.0039*dist)**2)
        col = col*(1-fogf[:,None])+fog*fogf[:,None]
        sx = W/2+cx/cz*focal; sy2 = Hh/2-cyy/cz*focal
        px = np.stack([sx[f2],sy2[f2]],2)
        tris.append((cz[f2].mean(1),px,np.clip(col,0,255).astype(int)))
    dep = np.concatenate([t[0] for t in tris]); px = np.concatenate([t[1] for t in tris])
    col = np.concatenate([t[2] for t in tris])
    for i in np.argsort(-dep):
        if px[i].max() < -50 or px[i].min() > max(W,Hh)+50: continue
        d.polygon([tuple(p) for p in px[i]],fill=tuple(col[i]))
    if crosshair:
        cx0,cy0 = W//2,Hh//2
        for dx,dy in [(0,-14),(0,14),(-14,0),(14,0)]:
            d.line([(cx0+dx*.45,cy0+dy*.45),(cx0+dx,cy0+dy)],fill=(240,240,230),width=2)
        d.ellipse([cx0-2,cy0-2,cx0+2,cy0+2],fill=(240,240,230))
    d.text((14,12),label,fill=(235,238,245))
    return img

def street_parts():
    parts = []
    # chão + estrada (+Z recuando) subdivididos: a lanterna é avaliada
    # por face, quad único gigante não mostraria o pool de luz.
    def grid(cx,cz,w,l,y,color,step=2.0):
        vs,fs = [],[]
        nx,nz = int(w/step),int(l/step)
        for iz in range(nz+1):
            for ix in range(nx+1):
                vs.append([cx-w/2+ix*step,y,cz-l/2+iz*step])
        for iz in range(nz):
            for ix in range(nx):
                a = iz*(nx+1)+ix; b = a+1; c2 = a+nx+1; d2 = c2+1
                fs += [[a,c2,d2],[a,d2,b]]
        return (np.array(vs,float),np.array(fs),np.tile(np.array(color,float),(len(vs),1)))
    parts.append(grid(0,45,90,110,-.01,[34,42,40],1.5))
    parts.append(grid(0,45,7.4,110,.02,[46,52,64],.925))
    for i in range(14):
        parts.append(box([0,.015,4+i*7],[.18,.02,2.6],[150,140,110]))
    # casas dos dois lados + janelas quentes
    for i,(x,z) in enumerate([(-11,14),(12,20),(-13,34),(13,44),(-12,58),(14,70)]):
        parts.append(box([x,2.1,z],[7,4.2,6],[52,48,58]))
        parts.append(box([x,4.45,z],[7.6,.5,6.6],[36,34,42]))
        for wx in [-1.8,1.2]:
            parts.append(box([x+wx,1.9,z-3.05],[1.1,1.3,.12],[255,186,104]))
    # postes + árvores
    for x,z in [(5.2,10),(-5.2,24),(5.2,38),(-5.2,54)]:
        parts.append(box([x,2.6,z],[.16,5.2,.16],[34,34,40]))
        parts.append(box([x,5.1,z],[.4,.2,.4],[255,200,120]))
    rng = np.random.default_rng(3)
    for i in range(18):
        x = rng.choice([-1,1])*rng.uniform(8,26); z = rng.uniform(6,90)
        parts.append(box([x,1.5,z],[.3,3,.3],[30,26,24]))
        parts.append(box([x,4.4,z],[2.8,3.6,2.8],[20,38,34]))
    # fantasma translúcido à frente (cilindro + cabeça, azul-esverdeado)
    parts.append(tube_part([1.6,.25,17],[1.6,1.55,17],.34,.26,[150,215,205],12))
    parts.append(box([1.6,1.78,17],[.42,.5,.42],[175,230,220]))
    return parts

def move_parts(parts,offset,yaw=0.0):
    cy,sy = np.cos(yaw),np.sin(yaw); out = []
    for v,f,c in parts:
        pv = v.copy()
        pv[:,0] = v[:,0]*cy+v[:,2]*sy; pv[:,2] = -v[:,0]*sy+v[:,2]*cy
        out.append((pv+np.array(offset),f,c))
    return out

def main():
    # ---- caçador andando (porte baixo, espingarda duas mãos) ----
    H = 1.86
    hp = actor_parts('modelos-3d/cacador.glb',H)
    panels = []
    for label,armR,armL,hand,twist,phase in [
        ('andando - espingarda porte baixo (frente)',(-.52,.14,-.20),(-.56,.10,-.16),(.92,0,0),-.10,np.pi/2),
        ('andando - espingarda porte baixo (3/4)',(-.52,.14,-.20),(-.56,.10,-.16),(.92,0,0),-.10,np.pi/2),
        ('andando - espingarda porte baixo (lado)',(-.52,.14,-.20),(-.56,.10,-.16),(.92,0,0),-.10,np.pi/2),
        ('mirando - espingarda duas maos (3/4)',(-.85,.06,-.22),(-.92,.24,-.20),(1.10,0,0),-.20,.4),
        ('mirando - revolver estendido (3/4)',(-1.25,.03,-.06),(-1.00,.22,-.28),(1.32,0,0),-.16,.4),
        ('andando - faca em guarda, braco livre balanca (lado)',(-.58,.08,-.45),(-.72,-.16,-.30),(.82,0,-.22),-.10,-np.pi/2),
    ]:
        amp = .57
        swing = np.sin(phase)*amp
        rots,dy,dx = pose_rots(phase,amp,.92,1.0,lean=.07,twist=twist,armR=armR,armL=armL)
        pp,world = posed(hp,rots,H,dy=dy,dx=dx)
        pp = pp+shotgun_parts(world,[-.06,-.16,.13],hand)
        yaw = 0 if 'frente' in label else (1.57 if 'lado' in label else .7)
        panels.append(render_ortho(pp,yaw=yaw,label=label))
    sheet(panels,3,f'{OUT}/cacador-andando.png')

    # ---- parceira andando (pernas refeitas, braços balançando) ----
    H2 = 1.68
    pp2 = actor_parts('modelos-3d/parceira-colorida.glb',H2,cell=.008,crop_legs=True)+[legs_part()]
    panels = []
    for phase in [np.pi/2,-np.pi/2]:
        rots,dy,dx = pose_rots(phase,.57,.95,1.0,lean=.06,arm_swing=1.25,spread=.16)
        pq,_ = posed(pp2,rots,H2,legx=.052,dy=dy,dx=dx)
        panels.append(render_ortho(pq,yaw=0,label=f'parceira andando fase {phase:+.2f} (frente)'))
        panels.append(render_ortho(pq,yaw=.7,label=f'parceira andando fase {phase:+.2f} (3/4)'))
        panels.append(render_ortho(pq,yaw=1.57,label=f'parceira andando fase {phase:+.2f} (lado)'))
    sheet(panels,3,f'{OUT}/parceira-andando.png')

    # ---- cena noturna com lanterna ----
    street = street_parts()
    rots,dy,dx = pose_rots(np.pi/2,.57,.92,1.0,lean=.07,twist=-.10,
                           armR=(-.52,.14,-.20),armL=(-.56,.10,-.16))
    hunter,world = posed(hp,rots,H,dy=dy,dx=dx)
    hunter = hunter+shotgun_parts(world,[-.06,-.16,.13],(.92,0,0))
    hunter_w = move_parts(hunter,[-.9,0,0])
    rots2,dy2,dx2 = pose_rots(-np.pi/2,.57,.95,1.0,lean=.06,arm_swing=1.25,spread=.16)
    partner,_ = posed(pp2,rots2,H2,legx=.052,dy=dy2,dx=dx2)
    partner_w = move_parts(partner,[.75,0,-.6])
    lamp_origin = np.array([-.9+.28,1.62,1.9])   # à frente/lado, como no jogo
    lamp_dir = np.array([0,-.06,1.0]); lamp_dir /= np.linalg.norm(lamp_dir)
    img = render_scene(1280,720,np.array([.4,2.3,-6.4]),0.0,.06,
                       hunter_w+partner_w,street,
                       'cena noturna - lanterna ligada (centro quente + spill)',
                       lamp_origin,lamp_dir)
    # cone volumétrico translúcido sobre a cena
    cone = Image.new('RGBA',(1280,720),(0,0,0,0)); cd = ImageDraw.Draw(cone)
    cd.polygon([(560,330),(700,330),(980,560),(300,560)],fill=(255,214,150,26))
    img = Image.alpha_composite(img.convert('RGBA'),cone.filter(ImageFilter.GaussianBlur(18))).convert('RGB')
    img.save(f'{OUT}/cena-lanterna.png'); print('salvo cena-lanterna.png')

    # ---- primeira pessoa: viewmodel ----
    vm = []
    # espingarda (frente +Z, mão da arma à direita da tela = -X local do jogo;
    # aqui coords de mundo com câmera olhando +Z: direita = +X)
    vm += [box([-.16,-.16,.80],[.05,.07,.95],[70,72,80]),
           box([-.15,-.21,.90],[.075,.08,.34],[170,108,62]),
           box([-.17,-.20,.44],[.07,.11,.30],[76,76,86]),
           box([-.20,-.28,.12],[.06,.14,.36],[185,122,70])]
    # braços/mãos: direita na empunhadura, esquerda na bomba
    vm.append(tube_part([-.55,-.58,-.08],[-.20,-.24,.40],.082,.056,[150,142,146]))
    vm.append(tube_part([.55,-.58,-.08],[-.10,-.26,.88],.082,.056,[150,142,146]))
    vm.append(box([-.19,-.23,.42],[.10,.12,.14],[196,142,100]))
    vm.append(box([-.10,-.26,.90],[.10,.11,.15],[196,142,100]))
    vm_w = move_parts(vm,[0,1.52,.55])
    img = render_scene(1280,720,np.array([0,1.66,-.1]),0.0,.03,
                       vm_w,street,
                       'primeira pessoa - maos segurando a espingarda (lanterna na mira)',
                       np.array([.28,1.62,.45]),lamp_dir,crosshair=True)
    img.save(f'{OUT}/primeira-pessoa-arma.png'); print('salvo primeira-pessoa-arma.png')

    # ---- terceira pessoa travado (mira por cima do ombro) ----
    rots,dy,dx = pose_rots(.3,.25,.92,1.0,lean=.05,twist=-.20,
                           armR=(-.85,.06,-.22),armL=(-.92,.24,-.20))
    hunter,world = posed(hp,rots,H,dy=dy,dx=dx)
    hunter = hunter+shotgun_parts(world,[-.06,-.16,.13],(1.10,0,0))
    hunter_w = move_parts(hunter,[-.55,0,1.2])
    img = render_scene(1280,720,np.array([.55,1.95,-2.6]),-.04,.05,
                       hunter_w,street,
                       'terceira pessoa travado - mira central por cima do ombro',
                       np.array([-.27,1.62,3.1]),lamp_dir,crosshair=True)
    img.save(f'{OUT}/terceira-travado-mira.png'); print('salvo terceira-travado-mira.png')

if __name__ == '__main__':
    main()

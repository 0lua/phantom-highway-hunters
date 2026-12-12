#!/usr/bin/env python3
"""Render offline (painter + PIL) do lobisomem GLB: frente/costas/lado.
Uso: python3 modelos-3d/render_lobisomem.py [glb] [prefixo-saida]
GLB com meshopt não é lido aqui — use o bruto ou um otimizado sem meshopt.
"""
import io, json, struct, sys
import numpy as np
from PIL import Image, ImageDraw

CT = {5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}

def load_glb(path):
    d = open(path,'rb').read(); ln = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20+ln]); off = 20+ln
    bln = struct.unpack('<I', d[off:off+4])[0]; buf = d[off+8:off+8+bln]
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        dt = CT[a['componentType']]; n = NC[a['type']]
        start = bv.get('byteOffset',0)+a.get('byteOffset',0)
        stride = bv.get('byteStride')
        if stride and stride != np.dtype(dt).itemsize*n:
            raw = np.frombuffer(buf, dtype=np.uint8, offset=start,
                                count=stride*(a['count']-1)+np.dtype(dt).itemsize*n)
            arr = np.lib.stride_tricks.as_strided(
                raw, shape=(a['count'], n*np.dtype(dt).itemsize),
                strides=(stride, 1)).copy().view(dt).reshape(a['count'], n)
        else:
            arr = np.frombuffer(buf, dtype=dt, count=a['count']*n,
                                offset=start).reshape(-1, n)
        if a.get('normalized'):
            info = np.iinfo(CT[a['componentType']])
            arr = np.maximum(arr.astype(float)/info.max, -1.0)
        return arr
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

def render(parts, yaw_deg, W=640, H=800):
    yaw = np.radians(yaw_deg)
    R = np.array([[np.cos(yaw),0,np.sin(yaw)],[0,1,0],[-np.sin(yaw),0,np.cos(yaw)]])
    img = Image.new('RGB',(W,H),(24,26,34)); dr = ImageDraw.Draw(img)
    tris = []
    for v,f,uv,tex in parts:
        vr = v@R.T
        # decimação leve para o painter não explodir
        step = max(1, len(f)//60000)
        f2 = f[::step]
        c = vr[f2].mean(1)
        n = np.cross(vr[f2[:,1]]-vr[f2[:,0]], vr[f2[:,2]]-vr[f2[:,0]])
        nl = np.linalg.norm(n,axis=1)+1e-9; n = n/nl[:,None]
        light = np.array([.4,.7,.6]); light/=np.linalg.norm(light)
        shade = .35+.65*np.abs(n@light)
        if tex is not None:
            uvc = uv[f2].mean(1)
            tx = np.clip((uvc[:,0]%1)*(tex.shape[1]-1),0,tex.shape[1]-1).astype(int)
            ty = np.clip((uvc[:,1]%1)*(tex.shape[0]-1),0,tex.shape[0]-1).astype(int)
            col = tex[ty,tx]*shade[:,None]
        else:
            col = np.tile(np.array([150.,150,160]),(len(f2),1))*shade[:,None]
        for i in range(len(f2)):
            tris.append((c[i,2], vr[f2[i]], col[i]))
    allv = np.vstack([p[0]@R.T for p in parts])
    mn,mx = allv.min(0), allv.max(0)
    s = min((W-40)/(mx[0]-mn[0]), (H-40)/(mx[1]-mn[1]))
    cx, cy = (mn[0]+mx[0])/2, (mn[1]+mx[1])/2
    tris.sort(key=lambda t:t[0])  # longe primeiro (z menor = longe p/ câmera em +z)
    for _,pts,col in tris:
        xy = [((p[0]-cx)*s+W/2, H/2-(p[1]-cy)*s) for p in pts]
        dr.polygon(xy, fill=tuple(np.clip(col,0,255).astype(int)))
    return img

if __name__ == '__main__':
    glb = sys.argv[1] if len(sys.argv)>1 else 'modelos-3d/lobisomem-bruto.glb'
    prefix = sys.argv[2] if len(sys.argv)>2 else '/tmp/lobisomem'
    parts = load_glb(glb)
    for name,yaw in [('frente',0),('costas',180),('lado',90)]:
        render(parts,yaw).save(f'{prefix}-{name}.png')
        print(f'{prefix}-{name}.png')

#!/usr/bin/env python3
"""Prévias frente/costas dos 3 modelos reais (rasterizador software).

Sem EGL nesta máquina: z-buffer + textura interpolada por baricêntrico
+ normais suaves (o painter antigo achatava e facetava o render).
Parceira sai como no jogo: malha recortada abaixo do quadril
(cropLegTriangles) + pernas refeitas de legs.ts exportadas via node.

Uso: decodifique os otimizados (meshopt) e aponte a pasta:
  GT=~/.npm/_npx/<hash>/node_modules/.bin/gltf-transform
  $GT copy modelos-3d/cacador-otimizado.glb /tmp/cacador-dec.glb
  $GT copy modelos-3d/parceira-otimizada.glb /tmp/parceira-dec.glb
  $GT copy modelos-3d/lobisomem-otimizado.glb /tmp/lobisomem-dec.glb
  python3 modelos-3d/render_previas.py /tmp [pasta-saida]
Saída padrão: ~/workspace/your_files/{cacador,parceira,lobisomem}-{frente,costas}.png
"""
import json
import subprocess
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, 'modelos-3d')
from corrigir_texturas import Glb  # noqa: E402


def load_parts(path):
    g = Glb(path)
    parts = []
    for prim, v, n, uv, f in g.parts():
        mat = g.j['materials'][prim['material']]
        ti = mat['pbrMetallicRoughness']['baseColorTexture']['index']
        tj = g.j['textures'][ti]
        src = tj.get('source', tj.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
        parts.append(dict(v=v, n=n, uv=uv, f=f, tex=g.image(src), col=None))
    return parts


def parceira_com_pernas(parts):
    """Normaliza p/ 1,68 m, recorta pernas originais e junta legs.ts."""
    allv = np.vstack([p['v'] for p in parts])
    mn, mx = allv.min(0), allv.max(0)
    s = 1.68 / (mx[1] - mn[1])
    off = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
    out = []
    for p in parts:
        v = (p['v'] - off) * s
        cent = v[p['f']].mean(1)
        keep = ~((v[p['f']][:, :, 1].min(1) < 0.47 * 1.68)
                 & (np.abs(cent[:, 0]) < 0.135 * 1.68))
        out.append(dict(v=v, n=p['n'], uv=p['uv'], f=p['f'][keep],
                        tex=p['tex'], col=None))
    js = """import { buildLegsGeometry } from './src/game/scene/glb/legs.ts';
const g = buildLegsGeometry(1.68);
console.log(JSON.stringify({positions: Array.from(g.positions),
  colors: Array.from(g.colors), index: Array.from(g.index)}));"""
    raw = subprocess.run(['node', '--input-type=module', '-e', js],
                         capture_output=True, text=True, check=True).stdout
    g = json.loads(raw)
    v = np.array(g['positions']).reshape(-1, 3)
    f = np.array(g['index']).reshape(-1, 3)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    out.append(dict(v=v, n=n, uv=np.zeros((len(v), 2)), f=f, tex=None,
                    col=np.array(g['colors']).reshape(-1, 3) * 255))
    return out


def render(parts, yaw_deg, W=640, H=800):
    yaw = np.radians(yaw_deg)
    R = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0],
                  [-np.sin(yaw), 0, np.cos(yaw)]])
    allv = np.vstack([p['v'] @ R.T for p in parts])
    mn, mx = allv.min(0), allv.max(0)
    s = min((W - 36) / (mx[0] - mn[0]), (H - 36) / (mx[1] - mn[1]))
    cx, cy = (mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2
    img = np.tile(np.array([26., 28, 38]), (H, W, 1))
    zbuf = np.full((H, W), -1e18)
    light = np.array([.45, .75, .65]); light /= np.linalg.norm(light)
    back = np.array([-.3, .5, -.8]); back /= np.linalg.norm(back)
    for p in parts:
        vr = p['v'] @ R.T
        nr = p['n'] @ R.T
        nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-12)
        shade_v = np.maximum(.38 + .62 * np.clip(nr @ light, 0, 1),
                             .30 + .45 * np.clip(nr @ back, 0, 1))
        sx = (vr[:, 0] - cx) * s + W / 2
        sy = H / 2 - (vr[:, 1] - cy) * s
        sz, uv, tex, col = vr[:, 2], p['uv'], p['tex'], p['col']
        for tri in p['f']:
            x, y = sx[tri], sy[tri]
            x0, x1 = int(max(0, x.min())), int(min(W - 1, np.ceil(x.max())))
            y0, y1 = int(max(0, y.min())), int(min(H - 1, np.ceil(y.max())))
            if x1 < x0 or y1 < y0:
                continue
            den = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
            if abs(den) < 1e-9:
                continue
            xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            w0 = ((y[1] - y[2]) * (xs - x[2]) + (x[2] - x[1]) * (ys - y[2])) / den
            w1 = ((y[2] - y[0]) * (xs - x[2]) + (x[0] - x[2]) * (ys - y[2])) / den
            w2 = 1 - w0 - w1
            inside = (w0 >= -0.001) & (w1 >= -0.001) & (w2 >= -0.001)
            if not inside.any():
                continue
            z = w0 * sz[tri[0]] + w1 * sz[tri[1]] + w2 * sz[tri[2]]
            sub = zbuf[y0:y1 + 1, x0:x1 + 1]
            upd = inside & (z > sub)
            if not upd.any():
                continue
            sh = w0 * shade_v[tri[0]] + w1 * shade_v[tri[1]] + w2 * shade_v[tri[2]]
            if tex is not None:
                u = w0 * uv[tri[0], 0] + w1 * uv[tri[1], 0] + w2 * uv[tri[2], 0]
                vv = w0 * uv[tri[0], 1] + w1 * uv[tri[1], 1] + w2 * uv[tri[2], 1]
                tx = np.clip((u % 1) * (tex.shape[1] - 1), 0, tex.shape[1] - 1).astype(int)
                ty = np.clip((vv % 1) * (tex.shape[0] - 1), 0, tex.shape[0] - 1).astype(int)
                c = tex[ty, tx]
            else:
                c = (w0[..., None] * col[tri[0]] + w1[..., None] * col[tri[1]]
                     + w2[..., None] * col[tri[2]])
            img[y0:y1 + 1, x0:x1 + 1][upd] = (c * sh[..., None])[upd]
            sub[upd] = z[upd]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
    out = sys.argv[2] if len(sys.argv) > 2 else '/home/hatch/workspace/your_files'
    for name in ['cacador', 'parceira', 'lobisomem']:
        parts = load_parts(f'{base}/{name}-dec.glb')
        if name == 'parceira':
            parts = parceira_com_pernas(parts)
        for view, yaw in [('frente', 0), ('costas', 180)]:
            render(parts, yaw).save(f'{out}/{name}-{view}.png')
            print(f'{out}/{name}-{view}.png')

#!/usr/bin/env python3
"""Prova visual das pernas refeitas da parceira (legs.ts).

Render offline por software (painter + PIL, sem EGL): modelo real
(parceira-colorida.glb, mesma geometria do jogo antes da otimização
meshopt) com o recorte abaixo do quadril + pernas novas exportadas do
TypeScript (node importa buildLegsGeometry — geometria idêntica à do
jogo), skinning/pose com a mesma matemática de skin.ts/Partner.tsx
(amp .55, soft .3, legSoft 1 andando; parado amp 0).

Painéis: frente parada | lado parada | frente andando | lado andando.
Uso: python3 modelos-3d/render_pernas_parceira.py [saida.png]
"""
import json
import subprocess
import sys

import numpy as np
import trimesh
from PIL import Image, ImageDraw

H = 1.68
LEG_BONE_X = 0.052
CUT_T, CUT_MAX_X = 0.47, 0.135  # idem legs.ts

BONES = ['hips', 'torso', 'chest', 'neck', 'head', 'shoulderL', 'elbowL',
         'shoulderR', 'elbowR', 'thighL', 'shinL', 'thighR', 'shinR']
PARENT = {'hips': None, 'torso': 'hips', 'chest': 'torso', 'neck': 'chest',
          'head': 'neck', 'shoulderL': 'chest', 'elbowL': 'shoulderL',
          'shoulderR': 'chest', 'elbowR': 'shoulderR', 'thighL': 'hips',
          'shinL': 'thighL', 'thighR': 'hips', 'shinR': 'thighR'}
REST = {'hips': (0, .52, 0), 'torso': (0, .62, 0), 'chest': (0, .74, 0),
        'neck': (0, .84, 0), 'head': (0, .87, 0),
        'shoulderL': (-.20, .82, 0), 'elbowL': (-.25, .62, 0),
        'shoulderR': (.20, .82, 0), 'elbowR': (.25, .62, 0),
        'thighL': (-LEG_BONE_X, .52, 0), 'shinL': (-LEG_BONE_X, .28, 0),
        'thighR': (LEG_BONE_X, .52, 0), 'shinR': (LEG_BONE_X, .28, 0)}


def sstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def skin_weights(x, y):
    """Porta de skinWeights (skin.ts), vetorizada."""
    t = y / H
    ax = np.abs(x) / H
    side_r = sstep(-.015, .015, x / H)
    side_l = 1 - side_r
    center = 1 - sstep(.05, .13, ax)
    armness = sstep(.155, .235, ax) * sstep(.36, .45, t) * (1 - sstep(.90, .97, t))
    fore = np.maximum(sstep(.68, .57, t), sstep(.34, .44, ax))
    upper = 1 - fore
    legness = 1 - sstep(.45, .55, t)
    thigh_band = sstep(.20, .30, t)
    shin_band = 1 - thigh_band

    def band(tt, a, b, c, d):
        return sstep(a, b, tt) * (1 - sstep(c, d, tt))

    scores = {
        'hips': band(t, .34, .46, .58, .68) * (0.35 + 0.65 * center) + legness * center * .9,
        'torso': band(t, .52, .60, .68, .76),
        'chest': band(t, .64, .72, .80, .87),
        'neck': band(t, .79, .83, .86, .90) * (0.25 + 0.75 * center),
        'head': sstep(.845, .885, t) * (0.2 + 0.8 * np.maximum(center, 1 - armness)),
        'shoulderL': armness * upper * side_l * 1.6,
        'elbowL': armness * fore * side_l * 1.6,
        'shoulderR': armness * upper * side_r * 1.6,
        'elbowR': armness * fore * side_r * 1.6,
        'thighL': legness * thigh_band * side_l * (1 - center * .55) * 1.5,
        'shinL': legness * shin_band * side_l * (1 - center * .55) * 1.5,
        'thighR': legness * thigh_band * side_r * (1 - center * .55) * 1.5,
        'shinR': legness * shin_band * side_r * (1 - center * .55) * 1.5,
    }
    trunk_damp = (1 - armness * .88) * (1 - legness * (1 - center) * .8)
    scores['torso'] *= trunk_damp
    scores['chest'] *= (1 - armness * .88)
    scores['neck'] *= (1 - armness * .7)
    scores['head'] *= (1 - armness * .55)
    mat = np.stack([scores[b] for b in BONES], 1)
    mat[mat <= 1e-6] = 0
    # top-4 como no jogo
    idx = np.argsort(-mat, 1)[:, :4]
    w = np.take_along_axis(mat, idx, 1)
    w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
    return idx, w


def rot(x, y, z):
    cx, cy, cz = np.cos([x, y, z]); sx, sy, sz = np.sin([x, y, z])
    # three Euler XYZ: R = Rx * Ry * Rz
    rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return rx @ ry @ rz


def pose_rotations(phase, amp, soft=.3, leg_soft=1.0, lean=0.0):
    """Porta de applyPose (skin.ts) p/ os parâmetros da parceira."""
    swing = np.sin(phase) * amp
    r = {b: (0.0, 0.0, 0.0) for b in BONES}
    hips_y = .52 * H + abs(np.cos(phase)) * .035 * H * amp
    r['hips'] = (lean * .35, swing * .07, swing * .05)
    r['torso'] = (lean * .65, -swing * .09, 0)
    r['chest'] = (lean * .45, -swing * .06, 0)
    r['neck'] = (-lean * .5, 0, 0)
    r['head'] = (-lean * .55 + np.sin(phase * 1.7) * .03 * (1 - amp),
                 np.sin(phase * .9) * .05 * (1 - amp), swing * .03)
    for side, sh, el in [(-1, 'shoulderL', 'elbowL'), (1, 'shoulderR', 'elbowR')]:
        arm_swing = (-swing if side < 0 else swing) * .58 * soft
        r[sh] = (arm_swing, 0, side * .08)
        r[el] = (-.22 * soft - amp * soft * max(0, swing if side < 0 else -swing) * .35, 0, 0)
    for side, th, sh in [(-1, 'thighL', 'shinL'), (1, 'thighR', 'shinR')]:
        leg_swing = (swing if side < 0 else -swing) * .62 * leg_soft
        r[th] = (leg_swing, 0, side * .02)
        r[sh] = (max(0, np.sin(phase - .7 + (0 if side < 0 else np.pi))) * .8 * amp * leg_soft + .04, 0, 0)
    return r, hips_y


def bone_matrices(phase, amp, lean=0.0):
    rots, hips_y = pose_rotations(phase, amp, lean=lean)
    rest = {b: np.array(REST[b]) * H for b in BONES}
    world, skin = {}, {}
    for b in BONES:
        parent = PARENT[b]
        local_t = rest[b] - (rest[parent] if parent else 0)
        if b == 'hips':
            local_t = np.array([0, hips_y, 0])
        m = np.eye(4)
        m[:3, :3] = rot(*rots[b])
        m[:3, 3] = local_t
        world[b] = (world[parent] @ m) if parent else m
        rest_m = np.eye(4)
        rest_m[:3, 3] = rest[b]
        skin[b] = world[b] @ np.linalg.inv(rest_m)
    return np.stack([skin[b] for b in BONES])


def apply_skin(v, idx, w, mats):
    out = np.zeros_like(v)
    vh = np.concatenate([v, np.ones((len(v), 1))], 1)
    for k in range(4):
        m = mats[idx[:, k]]                       # (n,4,4)
        moved = np.einsum('nij,nj->ni', m, vh)[:, :3]
        out += moved * w[:, k:k + 1]
    return out


def load_body():
    sc = trimesh.load('modelos-3d/parceira-colorida.glb')
    mn, mx = sc.bounds
    s = H / (mx[1] - mn[1])
    off = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
    parts = []
    removed = 0
    for g in sc.geometry.values():
        v = (np.array(g.vertices, float) - off) * s
        c = g.visual.to_color().vertex_colors[:, :3].astype(float)
        f = np.array(g.faces)
        centroid = v[f].mean(1)
        keep = ~((v[f][:, :, 1].min(1) < CUT_T * H) & (np.abs(centroid[:, 0]) < CUT_MAX_X * H))
        removed += int((~keep).sum())
        idx, w = skin_weights(v[:, 0], v[:, 1])
        parts.append((v, f[keep], c, idx, w))
    print(f'triângulos originais recortados: {removed}')
    return parts


def load_legs():
    js = """
import { buildLegsGeometry } from './src/game/scene/glb/legs.ts';
const g = buildLegsGeometry(1.68);
console.log(JSON.stringify({
  positions: Array.from(g.positions), colors: Array.from(g.colors),
  skinIndex: Array.from(g.skinIndex), skinWeight: Array.from(g.skinWeight),
  index: Array.from(g.index),
}));
"""
    out = subprocess.run(['node', '--input-type=module', '-e', js],
                         capture_output=True, text=True, check=True)
    g = json.loads(out.stdout)
    v = np.array(g['positions']).reshape(-1, 3)
    c = np.array(g['colors']).reshape(-1, 3) * 255
    f = np.array(g['index']).reshape(-1, 3)
    idx = np.array(g['skinIndex']).reshape(-1, 4)
    w = np.array(g['skinWeight']).reshape(-1, 4)
    print(f'pernas novas: {len(v)} vértices, {len(f)} triângulos, '
          f'x[{v[:,0].min():.3f},{v[:,0].max():.3f}] y[{v[:,1].min():.3f},{v[:,1].max():.3f}] '
          f'z[{v[:,2].min():.3f},{v[:,2].max():.3f}]')
    return (v, f, c, idx, w)


def render_panel(parts, mats, view, label, W=430, Hh=780, scale=415):
    img = Image.new('RGB', (W, Hh), (26, 28, 38))
    d = ImageDraw.Draw(img)
    # chão
    gy = Hh - 36
    d.rectangle([0, gy, W, Hh], fill=(38, 40, 48))
    d.line([(0, gy), (W, gy)], fill=(90, 92, 104))
    tris = []
    light = np.array([0.45, 0.75, 0.65])
    light /= np.linalg.norm(light)
    for v, f, c, idx, w in parts:
        pv = apply_skin(v, idx, w, mats)
        if view == 'front':
            xy = np.stack([pv[:, 0], pv[:, 1]], 1)
            depth = pv[:, 2]
        else:
            xy = np.stack([pv[:, 2], pv[:, 1]], 1)
            depth = -pv[:, 0]
        a, b_, cc = pv[f[:, 0]], pv[f[:, 1]], pv[f[:, 2]]
        n = np.cross(b_ - a, cc - a)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        # Material do jogo é FrontSide: descarta backfaces como o three.
        facing = n[:, 2] > 0 if view == 'front' else n[:, 0] > 0
        f = f[facing]; n = n[facing]
        shade = 0.42 + 0.58 * np.abs(n @ light)
        col = np.clip(c[f].mean(1) * shade[:, None], 0, 255).astype(int)
        dep = depth[f].mean(1)
        px = np.stack([W / 2 + xy[f, 0] * scale, gy - xy[f, 1] * scale], 2)
        tris.append((dep, px, col))
    dep = np.concatenate([t[0] for t in tris])
    px = np.concatenate([t[1] for t in tris])
    col = np.concatenate([t[2] for t in tris])
    for i in np.argsort(dep):
        d.polygon([tuple(p) for p in px[i]], fill=tuple(col[i]))
    d.text((12, 10), label, fill=(225, 228, 238))
    return img


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else '/tmp/parceira-pernas.png'
    parts = load_body() + [load_legs()]
    idle = bone_matrices(0.0, 0.0)
    walk = bone_matrices(np.pi / 2, 0.55, lean=0.08)  # meio da passada
    panels = [
        render_panel(parts, idle, 'front', 'parada - frente'),
        render_panel(parts, idle, 'side', 'parada - lado'),
        render_panel(parts, walk, 'front', 'andando - frente'),
        render_panel(parts, walk, 'side', 'andando - lado'),
    ]
    sheet = Image.new('RGB', (430 * 4, 780), (26, 28, 38))
    for i, p in enumerate(panels):
        sheet.paste(p, (430 * i, 0))
    sheet.save(out_path)
    print('salvo em', out_path)


if __name__ == '__main__':
    main()

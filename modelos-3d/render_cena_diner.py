#!/usr/bin/env python3
"""Render offline de conferência: cena noturna com a nova atmosfera
(fog global escuro/leve + névoa baixa localizada) e a parceira com as
pernas descruzadas andando ao lado do caçador.

Sem EGL nesta máquina: rasterização por software (painter + PIL) com os
modelos reais, a mesma matemática de fog do jogo (FogExp2, densidade
0,0039, cor azul-marinho) e o mesmo descruzamento de pernas de
src/game/scene/glb/skin.ts (uncrossLegs). É prova visual aproximada —
a confirmação final é no celular.
"""
import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter

W, H = 1280, 720
FOG = np.array([10, 18, 38], float)          # fog novo (azul-marinho)
SKY_TOP = np.array([4, 8, 22], float)
FOG_DENSITY = 0.0039                          # idem Scene.tsx (noite)


def sstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def uncross_legs(v, height, leg_x=0.062):
    """Porta de uncrossLegs (skin.ts) para conferir o resultado real."""
    v = v.copy()
    bin_h = 0.04 * height
    bins = int(np.ceil(0.56 * height / bin_h))
    centers = np.zeros((bins, 2, 2))
    for b in range(bins):
        for side in range(2):
            m = ((v[:, 1] >= b * bin_h) & (v[:, 1] < (b + 1) * bin_h)
                 & (np.abs(v[:, 0]) <= 0.14 * height)
                 & ((v[:, 0] < 0) if side == 0 else (v[:, 0] >= 0)))
            if m.sum() > 8:
                centers[b, side] = [v[m, 0].mean(), v[m, 2].mean()]
            elif b:
                centers[b, side] = centers[b - 1, side]
            else:
                centers[b, side] = [(leg_x if side else -leg_x) * height, 0]
    for _ in range(2):
        prev = centers.copy()
        for b in range(bins):
            a = prev[max(0, b - 1)]; c = prev[min(bins - 1, b + 1)]
            centers[b] = (a + 2 * prev[b] + c) / 4
    t = v[:, 1] / height
    w = sstep(0.56, 0.46, t)
    ok = (t < 0.56) & (np.abs(v[:, 0]) <= 0.16 * height) & (w > 0)
    idx = np.where(ok)[0]
    blend_r = sstep(-0.012 * height, 0.012 * height, v[idx, 0])
    bin_i = np.minimum(bins - 1, (v[idx, 1] / bin_h).astype(int))
    nx = np.zeros(len(idx)); nz = np.zeros(len(idx))
    for side in range(2):
        share = blend_r if side == 1 else 1 - blend_r
        target_x = (leg_x if side == 1 else -leg_x) * height
        nx += share * (target_x + (v[idx, 0] - centers[bin_i, side, 0]) * 0.92)
        nz += share * ((v[idx, 2] - centers[bin_i, side, 1]) * 0.92)
    v[idx, 0] += (nx - v[idx, 0]) * w[idx]
    v[idx, 2] += (nz - v[idx, 2]) * w[idx]
    return v


def walk_pose(v, height, phase, amp=0.85, leg_x=0.062):
    """Balanço de pernas espelhando applyPose: coxas em contralateral,
    canelas dobrando para trás. Rotação em torno do pivô do quadril."""
    v = v.copy()
    hip_y = 0.52 * height
    swing = np.sin(phase) * amp
    for side, sign in ((0, -1), (1, 1)):
        share = sstep(-0.02 * height, 0.02 * height, v[:, 0])
        if side == 0:
            share = 1 - share
        leg_w = share * sstep(0.56, 0.46, v[:, 1] / height)
        ang = (swing if side == 0 else -swing) * 0.55
        # coxa: gira em torno do quadril (eixo x)
        dy = v[:, 1] - hip_y; dz = v[:, 2]
        ca, sa = np.cos(ang), np.sin(ang)
        v[:, 1] = v[:, 1] + leg_w * (dy * ca - dz * sa - dy)
        v[:, 2] = v[:, 2] + leg_w * (dy * sa + dz * ca - dz)
        # canela: dobra extra abaixo do joelho
        knee_y = 0.28 * height
        shin_w = share * sstep(0.34, 0.24, v[:, 1] / height)
        bend = max(0.0, np.sin(phase - 0.7 + (0 if side == 0 else np.pi))) * 0.7 * amp
        dy = v[:, 1] - knee_y; dz = v[:, 2] - np.sin(ang) * (hip_y - knee_y) * -1
        ca, sa = np.cos(bend), np.sin(bend)
        v[:, 1] = v[:, 1] + shin_w * (dy * ca - dz * sa - dy)
        v[:, 2] = v[:, 2] + shin_w * (dy * sa + dz * ca - dz)
    v[:, 1] += abs(np.cos(phase)) * 0.03 * amp
    return v


def load_actor(path, height, uncross=False, phase=None, leg_x=0.09, flip_v=False):
    sc = trimesh.load(path, force='scene')
    parts = []
    all_v = []
    for node in sc.graph.nodes_geometry:
        T, geom = sc.graph[node]
        g = sc.geometry[geom]
        v = trimesh.transformations.transform_points(np.asarray(g.vertices, float), T)
        all_v.append(v)
        parts.append((v, np.asarray(g.faces), g))
    v_all = np.vstack(all_v)
    mn, mx = v_all.min(0), v_all.max(0)
    scale = height / (mx[1] - mn[1])
    sub = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
    out = []
    for v, f, g in parts:
        v = (v - sub) * scale
        if uncross:
            v = uncross_legs(v, height, leg_x)
        if phase is not None:
            v = walk_pose(v, height, phase, leg_x=leg_x)
        uv = np.asarray(g.visual.uv, float)
        tex = np.asarray(g.visual.material.baseColorTexture.convert('RGB'), float)
        out.append((v, f, uv, tex, flip_v))
    return out


def cluster_decimate(v, f, uv, cell=0.014):
    key = np.round(v / cell).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    nv = np.zeros((inv.max() + 1, 3)); nuv = np.zeros((inv.max() + 1, 2))
    cnt = np.bincount(inv).astype(float)
    for c in range(3):
        nv[:, c] = np.bincount(inv, weights=v[:, c]) / cnt
    for c in range(2):
        nuv[:, c] = np.bincount(inv, weights=uv[:, c]) / cnt
    nf = inv[f]
    keep = (nf[:, 0] != nf[:, 1]) & (nf[:, 1] != nf[:, 2]) & (nf[:, 0] != nf[:, 2])
    return nv, nf[keep], nuv


# Câmera simples olhando para -Z a partir de (0, 2.1, 8.2)
CAM = np.array([0.4, 2.15, 8.4])
FOCAL = 980.0


def project(p):
    d = CAM - p
    z = np.maximum(d[:, 2], 0.1)
    x = W / 2 + (p[:, 0] - CAM[0]) / z * FOCAL
    y = H * 0.58 - (p[:, 1] - CAM[1]) / z * FOCAL
    return np.stack([x, y], 1), z


def fog_blend(color, dist):
    f = 1 - np.exp(-(FOG_DENSITY * dist) ** 2)
    return color * (1 - f) + FOG * f


def main():
    img = Image.new('RGB', (W, H))
    px = np.zeros((H, W, 3))
    for y in range(H):
        t = y / H
        horizon = 0.58
        if t < horizon:
            px[y] = SKY_TOP + (FOG - SKY_TOP) * (t / horizon) ** 1.6
        else:
            px[y] = FOG + (np.array([16, 20, 26.]) - FOG) * ((t - horizon) / (1 - horizon))
    img = Image.fromarray(px.astype(np.uint8))
    draw = ImageDraw.Draw(img, 'RGBA')
    rng = np.random.default_rng(7)
    for _ in range(420):  # estrelas
        x, y = rng.uniform(0, W), rng.uniform(0, H * 0.5)
        b = rng.uniform(90, 255)
        draw.point((x, y), fill=(int(b), int(b), int(min(255, b * 1.05)), 255))
    # lua com halo
    halo = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse([W - 300, -38, W - 120, 142], fill=(150, 180, 230, 66))
    img = Image.alpha_composite(img.convert('RGBA'),
                                halo.filter(ImageFilter.GaussianBlur(42))).convert('RGB')
    draw = ImageDraw.Draw(img, 'RGBA')
    draw.ellipse([W - 232, 30, W - 188, 74], fill=(228, 238, 252, 255))

    tris = []  # (depth, polygon, color)

    def add_box(cx, cy, cz, sx, sy, sz, color):
        corners = np.array([[cx + dx * sx / 2, cy + dy * sy / 2, cz + dz * sz / 2]
                            for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)])
        faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        for fc in faces:
            p = corners[list(fc)]
            scr, z = project(p)
            tris.append((z.mean(), [tuple(s) for s in scr],
                         fog_blend(np.array(color, float), z.mean())))

    # chão e estrada recuando
    add_box(0, -0.06, -60, 220, 0.1, 160, (34, 42, 40))
    add_box(2.6, -0.02, -60, 7.4, 0.08, 160, (42, 46, 56))
    for i in range(16):  # faixas da estrada
        add_box(2.6, 0.015, 4 - i * 7, 0.18, 0.02, 2.6, (150, 140, 110))
    # diner à esquerda com janelas quentes
    add_box(-13, 1.9, -22, 13, 3.8, 7, (52, 44, 46))
    add_box(-13, 4.05, -22, 13.6, 0.5, 7.6, (38, 34, 40))
    for i in range(5):
        add_box(-17.5 + i * 2.3, 1.7, -18.4, 1.5, 1.7, 0.15, (255, 176, 92))
    add_box(-13, 4.75, -20, 6.5, 0.85, 0.3, (255, 92, 110))  # neon
    # casas/postes/árvores ao fundo
    for i, (x, z) in enumerate([(-24, -48), (16, -42), (24, -66), (-18, -78), (10, -95)]):
        add_box(x, 2.2, z, 7, 4.4, 6, (40, 42, 52))
        add_box(x - 1.4, 1.8, z + 3.05, 0.9, 1.1, 0.1, (255, 190, 110))
    for x, z in [(7.5, -6), (7.5, -26), (7.5, -46), (-4.5, -16), (-4.5, -38)]:
        add_box(x, 2.6, z, 0.16, 5.2, 0.16, (30, 30, 34))
        add_box(x - 0.7, 5.15, z, 1.5, 0.14, 0.14, (30, 30, 34))
        add_box(x - 1.35, 5.0, z, 0.34, 0.18, 0.34, (255, 196, 116))
    for i in range(26):
        x = rng.uniform(-46, 46); z = rng.uniform(-110, -14)
        if abs(x - 2.6) < 7:
            continue
        add_box(x, 1.5, z, 0.28, 3, 0.28, (26, 22, 20))
        add_box(x, 4.4, z, 2.6, 3.4, 2.6, (18, 34, 30))

    # atores reais
    actors = [
        (load_actor('modelos-3d/cacador.glb', 1.86, phase=0.9), np.array([-1.5, 0, 0.2]), 0.012),
        (load_actor('modelos-3d/parceira-colorida.glb', 1.68, uncross=True,
                    phase=0.9, leg_x=0.062, flip_v=True), np.array([-0.35, 0, 0.0]), 0.010),
    ]
    moon_dir = np.array([-0.45, 0.75, 0.5]); moon_dir /= np.linalg.norm(moon_dir)
    for parts, offset, cell in actors:
        for v, f, uv, tex, flip_v in parts:
            if cell > 0:
                v, f, uv = cluster_decimate(v, f, uv, cell)
            v = v + offset
            scr, z = project(v)
            tri_v = v[f]
            n = np.cross(tri_v[:, 1] - tri_v[:, 0], tri_v[:, 2] - tri_v[:, 0])
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
            shade = 0.52 + 0.85 * np.maximum(0, n @ moon_dir)
            # luz quente do diner/poste vindo da esquerda
            warm = np.maximum(0, n @ np.array([-0.8, 0.25, 0.45]))
            cuv = uv[f].mean(1)
            tx = np.clip((cuv[:, 0] % 1) * (tex.shape[1] - 1), 0, tex.shape[1] - 1).astype(int)
            vv = (1 - cuv[:, 1]) if flip_v else cuv[:, 1]
            ty = np.clip((vv % 1) * (tex.shape[0] - 1), 0, tex.shape[0] - 1).astype(int)
            base = tex[ty, tx]
            col = base * shade[:, None] * np.array([0.82, 0.9, 1.12])
            col += base * warm[:, None] * np.array([0.55, 0.34, 0.16])
            depth = z[f].mean(1)
            col = fog_blend(col, depth[:, None])
            scr_f = scr[f]
            for i in range(len(f)):
                if depth[i] < 0.5:
                    continue
                tris.append((depth[i], [tuple(s) for s in scr_f[i]], col[i]))

    import json as _json
    for path, offset in [('/tmp/demon.json', np.array([1.55, 0, -0.6])),
                         ('/tmp/ghost.json', np.array([3.4, 0, -4.5]))]:
        for part in _json.load(open(path)):
            v = np.array(part['verts'], float) + offset
            f = np.array(part['faces'], int)
            if len(f) == 0: continue
            scr, z = project(v)
            tri_v = v[f]
            n = np.cross(tri_v[:, 1] - tri_v[:, 0], tri_v[:, 2] - tri_v[:, 0])
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
            shade = 0.45 + 0.9 * np.maximum(0, n @ moon_dir)
            c = part['color']
            base = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], float)
            col = base[None, :] * shade[:, None] * np.array([0.85, 0.92, 1.1])
            depth = z[f].mean(1)
            col = fog_blend(col, depth[:, None])
            scr_f = scr[f]
            for i in range(len(f)):
                if depth[i] < 0.5: continue
                tris.append((depth[i], [tuple(s) for s in scr_f[i]], col[i]))
    tris.sort(key=lambda t: -t[0])
    for _, poly, color in tris:
        c = tuple(int(np.clip(v, 0, 255)) for v in color)
        draw.polygon(poly, fill=c + (255,))

    # névoa baixa localizada: bancos suaves sobre o chão, longe dos atores
    mist = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    md = ImageDraw.Draw(mist)
    rng2 = np.random.default_rng(13)
    for i in range(46):
        z = rng2.uniform(-70, -7)
        x = rng2.uniform(-34, 34)
        scr, dist = project(np.array([[x, 0.35, z]]))
        scale = FOCAL / dist[0]
        wdt = rng2.uniform(7, 17) * scale
        hgt = wdt * rng2.uniform(0.10, 0.17)
        alpha = int(np.clip(26 * (1 - abs(z) / 95), 4, 22))
        md.ellipse([scr[0, 0] - wdt / 2, scr[0, 1] - hgt / 2,
                    scr[0, 0] + wdt / 2, scr[0, 1] + hgt / 2],
                   fill=(110, 135, 175, alpha))
    mist = mist.filter(ImageFilter.GaussianBlur(16))
    img = Image.alpha_composite(img.convert('RGBA'), mist).convert('RGB')
    # vinheta leve
    vig = Image.new('L', (W, H), 0)
    vd = ImageDraw.Draw(vig)
    vd.ellipse([-W * 0.25, -H * 0.35, W * 1.25, H * 1.35], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(120))
    dark = Image.new('RGB', (W, H), (2, 4, 10))
    img = Image.composite(img, dark, vig.point(lambda v: int(90 + v * 0.65)))
    img.save('/home/hatch/workspace/your_files/cena-diner-fix.png')
    print('salvo cena-diner-fix.png', img.size)


if __name__ == '__main__':
    main()

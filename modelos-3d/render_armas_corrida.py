#!/usr/bin/env python3
"""Provas offline: corrida do cacador + 5 armas na mao + noite legivel.

Estende render_protagonistas.py (GLB real, rasterizador por software).
IMPORTANTE: skin_weights/pose_rots/CARRY/POSES/dimensoes das armas aqui
espelham src/game/scene/glb/skin.ts e src/game/scene/Player.tsx — ao
mexer num lado, atualize o outro (os testes em glb.test.ts travam os
valores criticos do lado TS).

Saidas em ~/workspace/your_files/: cacador-correndo.png,
armas-na-mao.png (parado+mirando por arma), armas-andando.png,
personagens-noite.png. Uso: python3 modelos-3d/render_armas_corrida.py
"""
import sys
sys.path.insert(0, 'modelos-3d')
import numpy as np
from PIL import Image, ImageDraw
import render_protagonistas as rp

OUT = '/home/hatch/workspace/your_files'
sstep = rp.sstep

# ---------------- skin.ts (espelho) ----------------
def skin_weights(x, y, z, H):
    t = y / H; ax = np.abs(x) / H
    side_r = sstep(-.015, .015, x / H); side_l = 1 - side_r
    center = 1 - sstep(.05, .13, ax)
    ellipse = np.hypot(x / (.102 * H), z / (.078 * H))
    arm_body = (sstep(.07, .17, ax) * sstep(.85, 1.9, ellipse)
                * sstep(.43, .51, t) * (1 - sstep(.84, .905, t)))
    hand = (sstep(.07, .11, ax) * (1 - sstep(.17, .22, ax))
            * sstep(.47, .52, t) * (1 - sstep(.60, .65, t)) * sstep(.03, .07, z / H))
    armness = np.maximum(arm_body, hand * .85)
    fore = np.maximum(sstep(.68, .57, t), sstep(.34, .44, ax)); upper = 1 - fore
    # Perna: quadril so segura a faixa central estreita (capa/entrepernas);
    # coxa/canela dominam o corredor da perna (antes o quadril segurava
    # ~55% da coxa alta e a perna esticava/deformava para tras correndo).
    leg_center = 1 - sstep(.022, .055, ax)
    legness = 1 - sstep(.44, .52, t)
    thigh_band = sstep(.225, .325, t); shin_band = 1 - thigh_band
    def band(tt, a, b, c, d): return sstep(a, b, tt) * (1 - sstep(c, d, tt))
    scores = {
      'hips': band(t, .34, .46, .58, .68) * (.35 + .65 * center)
              + legness * leg_center * .9,
      'torso': band(t, .52, .60, .68, .76), 'chest': band(t, .64, .72, .80, .87),
      'neck': band(t, .79, .83, .86, .90) * (.25 + .75 * center),
      'head': sstep(.845, .885, t) * (.2 + .8 * np.maximum(center, 1 - armness)),
      'shoulderL': armness * upper * side_l * 2.1, 'elbowL': armness * fore * side_l * 2.1,
      'shoulderR': armness * upper * side_r * 2.1, 'elbowR': armness * fore * side_r * 2.1,
      'thighL': legness * thigh_band * side_l * (1 - leg_center * .55) * 2.3,
      'shinL': legness * shin_band * side_l * (1 - leg_center * .55) * 2.3,
      'thighR': legness * thigh_band * side_r * (1 - leg_center * .55) * 2.3,
      'shinR': legness * shin_band * side_r * (1 - leg_center * .55) * 2.3}
    td = (1 - armness * .92) * (1 - legness * (1 - leg_center) * .85)
    scores['torso'] *= td; scores['chest'] *= (1 - armness * .92)
    scores['neck'] *= (1 - armness * .75); scores['head'] *= (1 - armness * .55)
    scores['hips'] *= (1 - armness * .6) * (1 - legness * (1 - leg_center) * .88)
    mat = np.stack([scores[b] for b in rp.BONES], 1); mat[mat <= 1e-6] = 0
    idx = np.argsort(-mat, 1)[:, :4]; w = np.take_along_axis(mat, idx, 1)
    return idx, w / np.maximum(w.sum(1, keepdims=True), 1e-9)

def diffuse(v, f, H, iters=6, alpha=.65):
    idx, w = skin_weights(v[:, 0], v[:, 1], v[:, 2], H)
    seed = np.zeros((len(v), 13))
    for k in range(4): seed[np.arange(len(v)), idx[:, k]] = w[:, k]
    e = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]])
    deg = np.bincount(e[:, 0], minlength=len(v)).astype(float); deg[deg == 0] = 1
    cur = seed.copy()
    for _ in range(iters):
        avg = np.zeros_like(cur); np.add.at(avg, e[:, 0], cur[e[:, 1]]); avg /= deg[:, None]
        cur = (1 - alpha) * seed + alpha * avg
    idx = np.argsort(-cur, 1)[:, :4]; w = np.take_along_axis(cur, idx, 1)
    return idx, w / np.maximum(w.sum(1, keepdims=True), 1e-9)

def actor_parts(path, H, cell=.009, crop_legs=False):
    parts = []
    for v, f, uv, tex in rp.normalized(path, H):
        v, f, uv = rp.decimate(v, f, uv, cell)
        if crop_legs:
            cent = v[f].mean(1)
            keep = ~((v[f][:, :, 1].min(1) < .47 * H) & (np.abs(cent[:, 0]) < .135 * H))
            f = f[keep]
        idx, w = diffuse(v, f, H)
        parts.append((v, f, rp.tex_colors(uv, tex), idx, w))
    return parts

def knee_flex(u, amp, leg_soft):
    """Flexao do joelho (skin.ts): pico logo apos a saida do pe, estende
    antes do apoio; teto menor p/ a canela nao virar horizontal."""
    return (np.power(np.maximum(0, np.sin(u - .30)), 1.6) * .62 * amp * leg_soft + .03)

def pose_rots(phase, amp, soft=1.0, leg_soft=1.0, lean=0.0, twist=0.0,
              armR=None, armL=None, arm_swing=1.0, spread=0.0, head_yaw=0.0):
    swing = np.sin(phase) * amp; r = {}
    r['hips'] = (lean * .35, swing * .09, swing * .055)
    r['torso'] = (lean * .65, twist - swing * .11, 0)
    r['chest'] = (lean * .45, twist * .6 - swing * .075, 0)
    r['neck'] = (-lean * .5, head_yaw * .4, 0)
    r['head'] = (-lean * .55, head_yaw * .8, swing * .03)
    for side, sh, el, expl in [(-1, 'shoulderL', 'elbowL', armL), (1, 'shoulderR', 'elbowR', armR)]:
        if expl: r[sh] = (expl[0], 0, expl[1]); r[el] = (expl[2], 0, 0); continue
        arm_sw = (-swing if side < 0 else swing) * .58 * soft * arm_swing
        r[sh] = (arm_sw, 0, side * (.08 + spread * .55))
        r[el] = (-.16 * soft - amp * soft * max(0, swing if side < 0 else -swing) * .3, 0, 0)
    for side, th, sh in [(-1, 'thighL', 'shinL'), (1, 'thighR', 'shinR')]:
        u = phase if side < 0 else phase + np.pi
        # coxa: amplitude menor correndo (amp alto nao vira espacate)
        r[th] = (np.sin(u) * amp * .52 * leg_soft, 0, side * .02)
        r[sh] = (knee_flex(u, amp, leg_soft), 0, 0)
    return r, abs(np.cos(phase)) * .035 * amp, swing * .018

# ---------------- poses por arma (espelho de Player.tsx) ----------------
# (rSh, rShZ, rEl, lSh, lShZ, lEl, twist, handX, handZ)
CARRY = {
  'sal':    (-.30, .08, -.32, -.36, .14, -.30, -.08, .52, 0),
  'ferro':  (-.34, .08, -.30, -.26, -.08, -.26, -.06, .55, 0),
  'prata':  (-.30, .08, -.36, -.24, -.12, -.26, -.06, .42, -.16),
  'estaca': (-.32, .10, -.38, -.24, -.12, -.26, -.05, .46, -.08),
  'agua':   (-.30, .08, -.40, -.24, -.12, -.26, -.05, .58, -.05),
}
POSES = {
  'sal':    (-.46, .05, -.26, -.52, .20, -.24, -.15, .62, 0),
  'ferro':  (-.60, .05, -.16, -.44, .16, -.30, -.12, .68, 0),
  'prata':  (-.42, .04, -.42, -.30, -.10, -.32, -.11, .58, -.20),
  'estaca': (-.56, .10, -.36, -.32, -.10, -.32, -.08, .66, -.10),
  'agua':   (-.50, .05, -.44, -.30, -.10, -.32, -.08, .78, -.06),
}
def lerp_pose(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))

# ---------------- armas (dimensoes reais de Player.tsx, metros) ----------------
def xf(base, p):
    return base[:3, :3] @ np.array(p, float) + base[:3, 3]
def wbox(base, c, s, col): return rp.box(c, s, col, base)
def wtube(base, p0, p1, r0, r1, col):
    return rp.tube_part(xf(base, p0), xf(base, p1), r0, r1, col, 12)

def weapon_parts(name, world, hand):
    m = np.eye(4); m[:3, 3] = [-.13, -.11, .06]          # socket maoDireita (models.ts)
    base = world['elbowR'] @ m
    hm = np.eye(4); hm[:3, :3] = rp.rot(hand[0], 0, hand[1])
    hm[:3, 3] = [0, -.02, .03] if name == 'agua' else [0, -.035, .01]
    base = base @ hm
    steel, wood, dark = [150, 155, 165], [165, 105, 58], [52, 54, 60]
    if name == 'sal':      # espingarda ~1,02 m (cano .66 + coronha)
        return [wtube(base, [0, .032, .08], [0, .032, .66], .017, .015, dark),
                wbox(base, [0, -.002, .30], [.056, .06, .26], wood),
                wbox(base, [0, .005, .03], [.052, .078, .20], dark),
                wbox(base, [0, -.07, -.22], [.045, .11, .30], wood)]
    if name == 'ferro':    # revolver ~.34 m total
        return [wtube(base, [0, .03, .0], [0, .03, .20], .016, .014, steel),
                wbox(base, [0, .008, -.01], [.04, .058, .11], dark),
                wtube(base, [0, .008, -.035], [0, .008, .03], .034, .034, steel),
                wbox(base, [0, -.075, -.075], [.038, .13, .055], wood)]
    if name == 'prata':    # faca ~.34 m total (lamina .21)
        return [wbox(base, [0, 0, .145], [.009, .042, .21], [215, 222, 232]),
                wbox(base, [0, 0, .03], [.11, .016, .02], [190, 150, 80]),
                wtube(base, [0, 0, .02], [0, 0, -.095], .016, .015, dark)]
    if name == 'estaca':   # estaca .40 m, diametro ~4 cm
        parts = [wtube(base, [0, 0, -.07], [0, 0, .33], .020, .002, wood)]
        for z in (-.045, .005, .055):
            parts.append(wtube(base, [0, 0, z - .012], [0, 0, z + .012], .023, .023, [232, 220, 192]))
        return parts
    # agua: frasco ~.20 m de altura, ~7,4 cm de diametro (eixo Y local)
    return [wtube(base, [0, -.125, 0], [0, .015, 0], .037, .034, [120, 170, 190]),
            wtube(base, [0, .015, 0], [0, .075, 0], .016, .015, [120, 170, 190]),
            wbox(base, [0, -.055, .036], [.045, .07, .006], [232, 220, 192])]

def hunter_with_weapon(hp, weapon, phase, amp, ready):
    p = lerp_pose(CARRY[weapon], POSES[weapon], ready)
    swing = np.sin(phase) * amp
    lsh = p[3]
    if weapon in ('prata', 'estaca', 'agua'):  # braco livre balanca
        lsh += swing * .5 * (1 - ready * .55)
    rots, dy, dx = pose_rots(phase, amp, .92, 1.0, lean=.05 + amp * .08,
                             twist=p[6], armR=(p[0], p[1], p[2]),
                             armL=(lsh, p[4], p[5]))
    pp, world = rp.posed(hp, rots, 1.86, dy=dy, dx=dx)
    return pp + weapon_parts(weapon, world, (p[7], p[8]))

# ---------------- render noturno (fill/rim sutis) ----------------
def render_night(parts, W=540, Hh=840, scale=405, yaw=.7, label=''):
    """Noite do jogo aprox.: lua fraca + ambiente azul + fill quente sutil
    de acompanhamento + rim frio (Scene.tsx/GlbActor: sem halo/bola)."""
    img = Image.new('RGB', (W, Hh), (7, 11, 26)); d = ImageDraw.Draw(img)
    gy = Hh - 42
    d.rectangle([0, gy, W, Hh], fill=(16, 22, 38)); d.line([(0, gy), (W, gy)], fill=(52, 66, 96))
    cy, sy = np.cos(yaw), np.sin(yaw)
    moon = np.array([-.45, .75, -.5]); moon /= np.linalg.norm(moon)
    fill = np.array([.55, .35, .8]); fill /= np.linalg.norm(fill)   # frente/lado, quente
    rim = np.array([-.3, .55, -.85]); rim /= np.linalg.norm(rim)     # tras, frio
    deps, pxs, cols = [], [], []
    for v, f, c in parts:
        pv = v.copy()
        pv[:, 0] = v[:, 0] * cy + v[:, 2] * sy; pv[:, 2] = -v[:, 0] * sy + v[:, 2] * cy
        # normais no espaco da camera p/ rim/fill coerentes com a vista
        a, b, cc = pv[f[:, 0]], pv[f[:, 1]], pv[f[:, 2]]
        n = np.cross(b - a, cc - a); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        facing = n[:, 2] > 0; f2, n = f[facing], n[facing]
        view = np.array([0, 0, 1.0])
        fres = np.power(1 - np.abs(n @ view), 2.2)
        shade = (.30 + .38 * np.maximum(0, n @ moon)
                 + .34 * np.maximum(0, n @ fill) + .55 * fres * np.maximum(0, n @ rim))
        col = c[f2].mean(1) * (1 - np.exp(-shade[:, None] * 1.25))
        col += np.array([255, 196, 140]) * (.10 * np.maximum(0, n @ fill))[:, None]
        col += np.array([150, 185, 255]) * (.16 * fres)[:, None]
        cols.append(np.clip(col, 0, 255).astype(int))
        deps.append(pv[f2, 2].mean(1))
        pxs.append(np.stack([W / 2 + pv[f2, 0] * scale, gy - pv[f2, 1] * scale], 2))
    dep = np.concatenate(deps); px = np.concatenate(pxs); col = np.concatenate(cols)
    for i in np.argsort(dep):
        d.polygon([tuple(p) for p in px[i]], fill=tuple(col[i]))
    d.text((14, 12), label, fill=(235, 238, 245))
    return img

def main():
    hp = actor_parts('modelos-3d/cacador.glb', 1.86)
    names = {'sal': 'espingarda (sal)', 'ferro': 'revolver (ferro)',
             'prata': 'faca de prata', 'estaca': 'estaca de madeira',
             'agua': 'agua benta'}

    # 1) corrida: 4 fases, vista lateral, estaca em porte de corrida
    panels = []
    for phase in [0.0, np.pi / 2, np.pi, 3 * np.pi / 2]:
        pp = hunter_with_weapon(hp, 'estaca', phase, .92, .18)
        panels.append(rp.render_ortho(pp, yaw=1.57,
                      label=f'correndo fase {phase:.2f} (lado)'))
    rp.sheet(panels, 2, f'{OUT}/cacador-correndo.png')

    # 2) cada arma: parado (porte, ready .62) + mirando (ready 1), 3/4
    panels = []
    for w in ['sal', 'ferro', 'prata', 'estaca', 'agua']:
        for ready, tag in [(.62, 'parado'), (1.0, 'mirando')]:
            pp = hunter_with_weapon(hp, w, .4, 0.0, ready)
            panels.append(rp.render_ortho(pp, yaw=.7, label=f'{names[w]} - {tag}'))
    rp.sheet(panels, 2, f'{OUT}/armas-na-mao.png')

    # 3) cada arma andando (porte baixo, ready .3), vista lateral
    panels = []
    for w in ['sal', 'ferro', 'prata', 'estaca', 'agua']:
        pp = hunter_with_weapon(hp, w, np.pi / 2, .57, .3)
        panels.append(rp.render_ortho(pp, yaw=1.57, label=f'{names[w]} - andando (lado)'))
    rp.sheet(panels, 3, f'{OUT}/armas-andando.png')

    # 4) noite: cacador + parceira (pernas refeitas) com fill/rim
    pp2 = actor_parts('modelos-3d/parceira-colorida.glb', 1.68, cell=.008,
                         crop_legs=True) + [rp.legs_part()]
    rots, dy, dx = pose_rots(np.pi / 2, .57, .95, 1.0, lean=.06,
                             arm_swing=1.25, spread=.16)
    partner, _ = rp.posed(pp2, rots, 1.68, legx=.052, dy=dy, dx=dx)
    hunter = hunter_with_weapon(hp, 'estaca', np.pi / 2, .57, .3)
    panels = [render_night(hunter, yaw=.7, label='cacador a noite (fill+rim)'),
              render_night(partner, yaw=.7, label='parceira a noite (fill+rim)'),
              render_night(hunter, yaw=1.57, label='cacador a noite (lado)'),
              render_night(partner, yaw=0, label='parceira a noite (frente)')]
    rp.sheet(panels, 2, f'{OUT}/personagens-noite.png')

if __name__ == '__main__':
    main()

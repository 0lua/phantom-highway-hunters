#!/usr/bin/env python3
"""Render offline v13 — noite meio-termo (feedback do Paulo: v12 clara demais).

Diferente do render_reforma_v12.py (cores finais pintadas à mão, ambiente
alto), este script reproduz a matemática do jogo para a prova refletir os
parâmetros reais de Scene.tsx/palette.ts/props.tsx:

  exposição ACES 1.10 | ambiente 0.26 | hemisfério 0.48 | IBL ~0.34
  luar direcional 1.30 (de (-52,58,-76)) | fog exp2 0.0026, cor profunda
  céu azul-noite profundo | postes 60 (decay 1.8) | janelas emissivas 1.7
  fill quente da dupla 3.4 + rim frio 2.2 | lanterna spot 210/70 (aprox.)

Pipeline: albedo sRGB -> linear, irradiância/pi (Lambert do three.js),
fog em linear, saturação/contraste/vinheta do FilmPass, ACES + sRGB.
Aproximações declaradas: IBL vira termo ambiente pequeno; sem sombras
projetadas (só NdotL); névoa baixa (GroundMist) omitida; texturas do
mundo viram albedo chapado próximo. Personagens são os GLBs reais.
Uso: ~/workspace/.render3d/bin/python modelos-3d/render_v13_noite.py
"""
import os
import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont

W, H = 1600, 900
EXPOSURE = 1.10
AMBIENT, HEMI, MOON_DIR, ENV = 0.26, 0.48, 1.30, 0.34
FOG_DENSITY = 0.0026
LAMP_I, LAMP_DECAY = 60.0, 1.8
FILL_I, RIM_I = 3.4, 2.2


def srgb2lin(c):
    c = np.asarray(c, float) / 255.0 if np.max(c) > 1.5 else np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


# Paleta v13 (palette.ts): valores sRGB nominais após o gradeNight.
SKY = srgb2lin([0.022, 0.045, 0.13])
FOG = srgb2lin([0.055, 0.09, 0.20])
MOON = srgb2lin([0.48, 0.60, 0.92])
AMBER = srgb2lin([0.93, 0.62, 0.30])          # --scene-amber aprox.
PAPER = srgb2lin([0.85, 0.80, 0.70])
GROUND_HEMI = srgb2lin([0.25, 0.38, 0.22])    # --scene-ground aprox.
MOON_L = np.array([-52.0, 58.0, -76.0])
MOON_L /= np.linalg.norm(MOON_L)


def aces(x):
    x = np.maximum(x, 0) * EXPOSURE
    return np.clip(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)


def film(hdr, sx=None, sy=None):
    """FilmPass: saturação 1.06, contraste em torno de .16, pretos azulados,
    vinheta .76 nas bordas; depois ACES (exposição) + sRGB -> 0..255."""
    hdr = np.asarray(hdr, float)
    luma = hdr @ np.array([0.2126, 0.7152, 0.0722])
    col = luma[..., None] + (hdr - luma[..., None]) * 1.06
    col = (col - 0.14) * 1.04 + 0.14
    col = col * 1.02 + np.array([0.0012, 0.0018, 0.0035])
    if sx is not None:
        d = np.hypot(sx / W - 0.5, sy / H - 0.5)
        vig = np.clip((0.92 - d) / (0.92 - 0.22), 0, 1)
        vig = vig * vig * (3 - 2 * vig)
        col = col * (0.76 + 0.24 * vig)[..., None]
    return (lin2srgb(aces(np.maximum(col, 0))) * 255).astype(int)


def font(sz, bold=False):
    p = "/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf" % ("-Bold" if bold else "")
    try:
        return ImageFont.truetype(p, sz)
    except Exception:
        return ImageFont.load_default()


def project(v, cam, yaw, pitch=0.06, fov=1.05):
    d = v - cam
    cy, sy = np.cos(-yaw), np.sin(-yaw)
    x = d[:, 0] * cy - d[:, 2] * sy
    z = d[:, 0] * sy + d[:, 2] * cy
    y = d[:, 1]
    cp, sp = np.cos(pitch), np.sin(pitch)
    y2, z2 = y * cp - z * sp, y * sp + z * cp
    f = (W / 2) / np.tan(fov / 2)
    return np.stack([W / 2 + x / np.maximum(z2, 0.3) * f,
                     H / 2 - y2 / np.maximum(z2, 0.3) * f], 1), z2


class Scene:
    """Coleta malhas (verts, faces, albedo linear por vértice, emissivo)."""

    def __init__(self):
        self.parts = []
        self.points = []       # (pos, cor linear, intensidade, decay)
        self.flash = None      # (pos, dir) lanterna

    def add(self, v, f, albedo, emissive=None):
        v = np.asarray(v, float)
        albedo = np.broadcast_to(np.asarray(albedo, float), (len(v), 3)).copy()
        em = np.zeros((len(v), 3)) if emissive is None else \
            np.broadcast_to(np.asarray(emissive, float), (len(v), 3)).copy()
        self.parts.append((v, np.asarray(f), albedo, em))

    def box(self, cx, cy, cz, w, h, dep, albedo, emissive=None):
        x, y, z = w / 2, h / 2, dep / 2
        v = [[cx - x, cy - y, cz - z], [cx + x, cy - y, cz - z],
             [cx + x, cy + y, cz - z], [cx - x, cy + y, cz - z],
             [cx - x, cy - y, cz + z], [cx + x, cy - y, cz + z],
             [cx + x, cy + y, cz + z], [cx - x, cy + y, cz + z]]
        f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 5, 4], [0, 1, 5],
             [1, 6, 5], [1, 2, 6], [2, 7, 6], [2, 3, 7], [3, 4, 7], [3, 0, 4]]
        self.add(v, f, albedo, emissive)

    def roof(self, cx, cy, cz, w, h, dep, albedo):
        x, z = w / 2, dep / 2
        v = [[cx - x, cy, cz - z], [cx + x, cy, cz - z], [cx + x, cy, cz + z],
             [cx - x, cy, cz + z], [cx, cy + h, cz - z], [cx, cy + h, cz + z]]
        f = [[0, 4, 1], [3, 2, 5], [0, 5, 4], [0, 3, 5], [1, 5, 2], [1, 4, 5]]
        self.add(v, f, albedo)

    def grid(self, x0, x1, z0, z1, y, step, albedo):
        xs = np.linspace(x0, x1, max(2, round((x1 - x0) / step) + 1))
        zs = np.linspace(z0, z1, max(2, round((z0 - z1) / step) + 1))
        v = [[x, y, z] for z in zs for x in xs]
        nx = len(xs)
        f = []
        for j in range(len(zs) - 1):
            for i in range(nx - 1):
                a, b = j * nx + i, j * nx + i + 1
                f += [[a, b, b + nx], [a, b + nx, a + nx]]
        self.add(v, f, albedo)

    def vwall(self, cx, cz, w, h, albedo, step=1.7):
        xs = np.linspace(cx - w / 2, cx + w / 2, max(2, round(w / step) + 1))
        ys = np.linspace(0, h, max(2, round(h / (step * 0.85)) + 1))
        v = [[x, y, cz] for y in ys for x in xs]
        nx = len(xs)
        f = []
        for j in range(len(ys) - 1):
            for i in range(nx - 1):
                a, b = j * nx + i, j * nx + i + 1
                f += [[a, b, b + nx], [a, b + nx, a + nx]]
        self.add(v, f, albedo)

    def swall(self, cx, cz, dep, h, albedo, flip=False, step=1.7):
        zs = np.linspace(cz - dep / 2, cz + dep / 2, max(2, round(dep / step) + 1))
        ys = np.linspace(0, h, max(2, round(h / (step * 0.85)) + 1))
        v = [[cx, y, z] for y in ys for z in zs]
        nz = len(zs)
        f = []
        for j in range(len(ys) - 1):
            for i in range(nz - 1):
                a, b = j * nz + i, j * nz + i + 1
                tris = [[a, b, b + nz], [a, b + nz, a + nz]]
                f += [t[::-1] for t in tris] if flip else tris
        self.add(v, f, albedo)

    def cone(self, cx, cz, r, h, y0, albedo, seg=10):
        v = [[cx + r * np.cos(a), y0, cz + r * np.sin(a)]
             for a in np.linspace(0, 2 * np.pi, seg, endpoint=False)]
        v.append([cx, y0 + h, cz])
        f = [[i, seg, (i + 1) % seg] for i in range(seg)]
        self.add(v, f, albedo)

    def glb(self, path, height, pos, yaw=0.0):
        m = trimesh.load(path, force='mesh')
        v = np.array(m.vertices, float)
        v[:, 1] -= v[:, 1].min()
        v *= height / max(v[:, 1].max(), 1e-6)
        cy, sy = np.cos(yaw), np.sin(yaw)
        v = np.stack([v[:, 0] * cy - v[:, 2] * sy, v[:, 1],
                      v[:, 0] * sy + v[:, 2] * cy], 1) + np.array(pos)
        try:
            uv = np.array(m.visual.uv)
            tex = np.array(m.visual.material.baseColorTexture.convert('RGB'), float)
            px = np.clip((uv[:, 0] % 1) * (tex.shape[1] - 1), 0, tex.shape[1] - 1).astype(int)
            py = np.clip((1 - uv[:, 1] % 1) * (tex.shape[0] - 1), 0, tex.shape[0] - 1).astype(int)
            albedo = srgb2lin(tex[py, px])
        except Exception:
            albedo = srgb2lin([150, 130, 110])
        self.add(v, np.array(m.faces), albedo)

    def render(self, cam, yaw):
        img = Image.new('RGB', (W, H))
        d = ImageDraw.Draw(img, 'RGBA')
        # Céu: gradiente do shader (horizonte=fog, zênite=sky, base escurece)
        for yy in range(H):
            h = (H / 2 - yy) / (H / 2) * 0.55
            t = np.clip((h + 0.04) / 0.59, 0, 1) ** 0.8
            col = (FOG * (1 - t) + SKY * t) * (0.55 + 0.45 * np.clip((h + 0.25) / 0.27, 0, 1))
            d.line([(0, yy), (W, yy)], fill=tuple(film(col)))
        rng = np.random.default_rng(7)
        for _ in range(260):
            x, y = rng.integers(0, W), rng.integers(0, 400)
            a = int(rng.integers(70, 200))
            d.point((x, y), fill=(a, a, min(255, a + 25), 255))
        # Lua: disco moon*1.45 + halos contidos (opacidades v13)
        mx, my = W - 280, 110
        arr = np.asarray(img).astype(float)
        yy, xx = np.mgrid[0:H, 0:W]
        rr = np.hypot(xx - mx, yy - my)
        alpha = (0.34 * np.exp(-(rr / 78.0) ** 2))[..., None]
        arr = arr * (1 - alpha) + np.array(film(MOON * 0.9), float) * alpha
        img = Image.fromarray(arr.astype(np.uint8))
        d = ImageDraw.Draw(img, 'RGBA')
        d.ellipse([mx - 46, my - 46, mx + 46, my + 46], fill=tuple(film(MOON * 1.45)))

        verts, faces, alb, emi, off = [], [], [], [], 0
        for v, f, a, e in self.parts:
            verts.append(v); faces.append(f + off); alb.append(a); emi.append(e)
            off += len(v)
        verts, faces = np.vstack(verts), np.vstack(faces)
        alb, emi = np.vstack(alb), np.vstack(emi)
        pts, depth = project(verts, cam, yaw)
        tri = faces[(depth[faces] > 0.35).all(1)]
        dep = depth[tri].mean(1)
        centers = verts[tri].mean(1)
        n = np.cross(verts[tri[:, 1]] - verts[tri[:, 0]],
                     verts[tri[:, 2]] - verts[tri[:, 0]])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        # Irradiância linear (three.js: difuso = albedo/pi * irradiância)
        irr = np.tile(AMBIENT * MOON, (len(tri), 1))
        hemi_mix = 0.5 + 0.5 * n[:, 1:2]
        irr += HEMI * (GROUND_HEMI * (1 - hemi_mix) + MOON * hemi_mix)
        irr += ENV * 0.35 * MOON * (0.6 + 0.4 * n[:, 1:2])   # IBL aprox.
        irr += MOON_DIR * MOON * np.clip(n @ MOON_L, 0, None)[:, None]
        for pos, color, inten, decay in self.points:
            to = np.asarray(pos, float) - centers
            dist = np.maximum(np.linalg.norm(to, axis=1), 0.4)
            ndl = np.clip(np.einsum('ij,ij->i', n, to / dist[:, None]), 0, None)
            irr += color * (inten / dist ** decay * ndl)[:, None]
        if self.flash is not None:
            pos, fdir = self.flash
            to = centers - np.asarray(pos, float)
            dist = np.maximum(np.linalg.norm(to, axis=1), 0.4)
            cosang = (to / dist[:, None]) @ np.asarray(fdir, float)
            def cone(outer, penumbra):
                t = np.clip((cosang - np.cos(outer)) /
                            (np.cos(outer * (1 - penumbra)) - np.cos(outer)), 0, 1)
                return t * t * (3 - 2 * t)
            ndl = np.clip(np.einsum('ij,ij->i', n, -to / dist[:, None]), 0, None)
            irr += PAPER * (210.0 / dist ** 1.65 * cone(0.36, 0.55) * ndl)[:, None]
            irr += AMBER * (70.0 / dist ** 1.45 * cone(0.68, 0.95) * ndl)[:, None]
        hdr = alb[tri].mean(1) / np.pi * irr + emi[tri].mean(1)
        fogf = 1 - np.exp(-(dep * FOG_DENSITY) ** 2)          # FogExp2 do three
        hdr = hdr * (1 - fogf[:, None]) + FOG * fogf[:, None]
        screen = pts[tri].mean(1)
        rgb = film(hdr, screen[:, 0], screen[:, 1])
        for i in np.argsort(-dep):
            d.polygon([tuple(pts[j]) for j in tri[i]], fill=tuple(rgb[i]) + (255,))
        return img


BASE = os.path.expanduser('~/workspace/projects/phantom-highway-hunters/modelos-3d')
OUT = os.path.expanduser('~/workspace/your_files')
GRASS = srgb2lin([66, 98, 52])
ASPHALT = srgb2lin([58, 62, 70])
GRAVEL = srgb2lin([96, 88, 76])
STRIPE = srgb2lin([198, 158, 62])
PINE = srgb2lin([34, 58, 40])
TRUNK = srgb2lin([74, 54, 38])
METAL = srgb2lin([70, 78, 90])
GLASS_DARK = srgb2lin([26, 38, 52])


def street(sc, houses=True, focus=(0.0, 9.0)):
    sc.grid(-70, -8.2, 26, -150, -0.02, 4.0, GRASS)
    sc.grid(8.2, 70, 26, -150, -0.02, 4.0, GRASS)
    sc.grid(-8.2, -5.25, 26, -150, 0.0, 2.95, GRAVEL)
    sc.grid(5.25, 8.2, 26, -150, 0.0, 2.95, GRAVEL)
    sc.grid(-5.25, 5.25, 26, -150, 0.02, 1.75, ASPHALT)
    for i in range(20):
        sc.box(0, 0.06, 18 - i * 8.5, 0.18, 0.04, 3.0, STRIPE)
    # Postes: cabeça emissiva 1.9; luz real só nos 3 mais perto (jogo)
    lamp_heads = []
    for side in (-1, 1):
        for i in range(6):
            z, x = 6 - i * 22, side * 7.5
            sc.box(x, 2.9, z, 0.18, 5.8, 0.18, METAL)
            sc.box(x - side * 0.8, 5.8, z, 1.7, 0.14, 0.3, METAL)
            sc.box(x - side * 1.5, 5.65, z, 0.7, 0.18, 0.42, AMBER,
                   emissive=AMBER * 1.9)
            lamp_heads.append((x - side * 1.5, 5.65, z))
    for pos in sorted(lamp_heads,
                      key=lambda q: (q[0] - focus[0]) ** 2 + (q[2] - focus[1]) ** 2)[:3]:
        sc.points.append((pos, AMBER, LAMP_I, LAMP_DECAY))
    if not houses:
        return
    tints = [[214, 200, 176], [196, 178, 152], [220, 196, 158],
             [182, 200, 208], [206, 188, 170], [218, 208, 188]]
    for i, (x, z) in enumerate([(-18, -14), (19, -26), (-20, -44),
                                (21, -58), (-19, -78), (20, -92)]):
        w, dep, h = 11, 10, 6.4
        tint = srgb2lin(tints[i % len(tints)])
        sc.vwall(x, z + dep / 2, w, h, tint)
        sc.swall(x - w / 2, z, dep, h, tint)
        sc.swall(x + w / 2, z, dep, h, tint, flip=True)
        sc.roof(x, h, z, w + 1.2, 2.9, dep + 1.2,
                srgb2lin([112, 66, 56] if i % 2 else [80, 90, 108]))
        for k, fx in enumerate((-w / 3.1, w / 3.1)):
            for j, fy in enumerate((2.55, 5.0)):
                lit = (i + k + j) % 3 != 0     # nem toda janela acesa
                sc.box(x + fx, fy, z + dep / 2 + 0.07, 1.05, 1.35, 0.12, PAPER)
                sc.box(x + fx, fy, z + dep / 2 + 0.14, 0.88, 1.18, 0.1,
                       AMBER if lit else GLASS_DARK,
                       emissive=AMBER * 1.7 if lit else None)
        sc.box(x, 1.45, z + dep / 2 + 0.08, 1.25, 2.9, 0.16, srgb2lin([104, 68, 42]))
        sc.box(x, 3.1, z + dep / 2 + 1.8, w * 0.85, 0.18, 3.6, srgb2lin([84, 92, 108]))
    # Pinheiros escuros entre as casas (silhueta contra o céu)
    for x, z, s in [(-13, -30, 1.1), (14, -40, 1.3), (-14, -62, 1.2),
                    (13, -74, 1.0), (-13, -4, 0.9), (14, -12, 1.15)]:
        sc.box(x, 1.2 * s, z, 0.35, 2.4 * s, 0.35, TRUNK)
        sc.cone(x, z, 2.2 * s, 5.5 * s, 1.8 * s, PINE)
        sc.cone(x, z, 1.6 * s, 4.2 * s, 4.2 * s, PINE)


def duo(sc, cx, cz, flash=True):
    """Dupla real + fill quente atrás / rim frio à frente (Scene.tsx)."""
    sc.glb(f'{BASE}/cacador.glb', 1.86, (cx, 0, cz), yaw=np.pi)
    sc.glb(f'{BASE}/parceira-colorida.glb', 1.68, (cx + 1.5, 0, cz + 0.4), yaw=np.pi)
    mx, mz = cx + 0.75, cz + 0.2
    sc.points.append(((mx - 1.5, 2.3, mz + 2.4), AMBER, FILL_I, 1.9))
    sc.points.append(((mx + 0.8, 2.5, mz - 3.1), MOON, RIM_I, 1.9))
    if flash:
        sc.flash = ((cx, 1.62, cz - 0.5), (0.0, -0.10, -0.995))  # lanterna p/ frente


# --- Rua à noite ---
sc = Scene()
street(sc)
duo(sc, -0.6, 9.0)
img = sc.render(np.array([2.2, 2.7, 17.0]), np.pi)
img.save(f'{OUT}/v13-rua-noite.png')

# --- Diner ---
sc = Scene()
street(sc, houses=False, focus=(2.0, -9.0))
sc.grid(-26, -8.2, -14, -40, 0.01, 2.5, ASPHALT)        # estacionamento
sc.vwall(-4, -23.5, 17, 5.8, srgb2lin([168, 142, 106]))
sc.swall(-12.5, -28, 9, 5.8, srgb2lin([168, 142, 106]))
sc.swall(4.5, -28, 9, 5.8, srgb2lin([168, 142, 106]), flip=True)
sc.box(-4, 6.15, -28, 18, 0.7, 10, srgb2lin([126, 40, 40]))
sc.box(-4, 4.55, -22.9, 16, 0.16, 2.6, PAPER)
for fx in (-10.5, -7.5, -0.5, 2.5):
    sc.box(fx, 2.7, -23.4, 2.7, 2.1, 0.14, AMBER, emissive=AMBER * 1.7)
sc.box(-4, 1.6, -23.4, 1.4, 3.2, 0.14, GLASS_DARK)
sc.points.append(((-4, 3.0, -20.0), AMBER, 50.0 * 0.78, 2.0))  # PlaceLight 50 x pool .78, 3,5m da fachada
duo(sc, 2.0, -9.0, flash=False)  # abrigo: lanterna desligada
cam = np.array([7.5, 3.6, 3.0])
img = sc.render(cam, np.pi - 0.18)
d = ImageDraw.Draw(img, 'RGBA')
# Letreiro neon (emissivo no jogo; aqui desenhado por cima, como na v12)
pts, _ = project(np.array([[-4, 8.1, -24.0]]), cam, np.pi - 0.18)
x, y = pts[0]
d.rounded_rectangle([x - 330, y - 62, x + 330, y + 62], 18,
                    fill=(16, 12, 26, 238), outline=(255, 110, 140), width=4)
d.text((x, y - 32), "ÚLTIMA PARADA", font=font(58, True),
       fill=(255, 150, 175), anchor='mm')
d.text((x, y + 30), "DINER · CAFÉ & ABRIGO", font=font(30, True),
       fill=(140, 230, 255), anchor='mm')
img.save(f'{OUT}/v13-diner.png')
print('renders v13 ok')

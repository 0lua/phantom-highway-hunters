#!/usr/bin/env python3
"""Render offline de conferência: grama + chão detalhado + casas maiores.

Sem EGL nesta máquina: rasterização por software (painter + PIL) de duas
vistas da cena com as MESMAS medidas do jogo depois da rodada — casas de
13,5×12,2 m com beiral a 7,0–7,2 m e telhado de 2,9 m, diner com parede
de 5,8 m, personagem de 1,86 m e carro de ~5,3 m como referência de
escala, acostamento de cascalho, asfalto com sulcos/remendos, trilhas e
tufos de grama noturna (verde fechado, parte seca) ao redor. É prova
visual aproximada — a confirmação final é no celular do Paulo.
"""
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

random.seed(13)
W, H = 1600, 900
FOG = np.array([10, 18, 38], float)
FOG_DENSITY = 0.0039


def seeded(n):
    v = math.sin(n * 127.1 + 311.7) * 43758.5453
    return v - math.floor(v)


class Camera:
    def __init__(self, pos, look, fov=58):
        self.pos = np.array(pos, float)
        fwd = np.array(look, float) - self.pos
        self.fwd = fwd / np.linalg.norm(fwd)
        self.right = np.cross(self.fwd, [0, 1, 0])
        self.right /= np.linalg.norm(self.right)
        self.up = np.cross(self.right, self.fwd)
        self.focal = (H / 2) / math.tan(math.radians(fov / 2))

    def project(self, p):
        d = np.array(p, float) - self.pos
        z = float(d @ self.fwd)
        if z < 0.4:
            return None
        x = W / 2 + float(d @ self.right) / z * self.focal
        y = H / 2 - float(d @ self.up) / z * self.focal
        return (x, y, z)


class Scene:
    def __init__(self, cam):
        self.cam = cam
        self.items = []  # (depth, polygon points, color)

    def poly(self, pts, color, emissive=0.0):
        proj = [self.cam.project(p) for p in pts]
        if any(p is None for p in proj):
            return
        depth = float(np.mean([p[2] for p in proj]))
        # luz da lua (fria, de cima/esquerda) + ambiente noturno
        a, b, c = (np.array(pts[i], float) for i in range(3))
        n = np.cross(b - a, c - a)
        norm = np.linalg.norm(n)
        shade = 0.42
        if norm > 1e-6:
            n = n / norm
            shade += 0.5 * max(0.0, float(n @ np.array([-0.35, 0.85, 0.4])))
        col = np.array(color, float) * (shade + emissive)
        fog_f = 1 - math.exp(-(FOG_DENSITY * depth) ** 2 * 6)
        col = col * (1 - fog_f) + FOG * fog_f
        self.items.append((depth, [(p[0], p[1]) for p in proj],
                           tuple(int(max(0, min(255, v))) for v in col)))

    def box(self, cx, cy, cz, sx, sy, sz, color, yaw=0.0, emissive=0.0):
        c, s = math.cos(yaw), math.sin(yaw)
        corners = []
        for dx, dy, dz in [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
                           (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]:
            lx, lz = dx * sx / 2, dz * sz / 2
            corners.append((cx + lx * c + lz * s, cy + dy * sy / 2, cz - lx * s + lz * c))
        for face in [(0, 1, 2, 3), (5, 4, 7, 6), (4, 0, 3, 7), (1, 5, 6, 2), (3, 2, 6, 7)]:
            self.poly([corners[i] for i in face], color, emissive)

    def roof(self, cx, cy, cz, w, h, d, color, yaw=0.0):
        c, s = math.cos(yaw), math.sin(yaw)
        def pt(lx, ly, lz):
            return (cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c)
        a, b = pt(-w / 2, 0, -d / 2), pt(w / 2, 0, -d / 2)
        e, f = pt(-w / 2, 0, d / 2), pt(w / 2, 0, d / 2)
        g, k = pt(0, h, -d / 2), pt(0, h, d / 2)
        for tri in [(a, g, k, e), (b, f, k, g), (e, k, f), (b, g, a)]:
            self.poly(list(tri), color)

    def quad_ground(self, cx, cz, sx, sz, color, y=0.02, yaw=0.0):
        c, s = math.cos(yaw), math.sin(yaw)
        pts = []
        for dx, dz in [(-1, -1), (1, -1), (1, 1), (-1, 1)]:
            lx, lz = dx * sx / 2, dz * sz / 2
            pts.append((cx + lx * c + lz * s, y, cz - lx * s + lz * c))
        self.poly(pts, color)


def ground_and_road(sc, x0, x1, z0, z1):
    # chão em grade de 2,5 m com variação terra/capim/capim seco
    step = 2.5
    x = x0
    while x < x1:
        z = z0
        while z < z1:
            n = math.sin(x * .021 + math.sin(z * .017) * 2.1) * .5 + math.sin(z * .013) * .5
            dry = math.sin(x * .057 + 40) * math.sin(z * .049 - 25)
            base = np.array([38, 52, 34], float) * (0.75 + n * .3)
            if dry > .45:
                base = base * .6 + np.array([86, 72, 44]) * .55
            if abs(x) < 9:  # poeira perto da estrada
                base = base * .7 + np.array([70, 60, 46]) * .45
            sc.quad_ground(x + step / 2, z + step / 2, step + .05, step + .05, base, y=-0.05)
            z += step
        x += step
    # acostamento de cascalho + asfalto com sulcos
    for side in (-1, 1):
        sc.quad_ground(side * 6.55, (z0 + z1) / 2, 2.7, z1 - z0, (88, 80, 68), y=0.0)
    sc.quad_ground(0, (z0 + z1) / 2, 10.5, z1 - z0, (34, 35, 40), y=0.015)
    for fx in (-3.4, -1.7, 1.7, 3.4):  # sulcos de pneu
        sc.quad_ground(fx, (z0 + z1) / 2, 1.15, z1 - z0, (24, 25, 29), y=0.025)
    for side in (-1, 1):  # faixas de borda gastas
        sc.quad_ground(side * 4.6, (z0 + z1) / 2, .12, z1 - z0, (150, 138, 105), y=0.03)
    z = z0 + 2
    while z < z1:  # tracejado central
        sc.quad_ground(0, z, .17, 3.1, (168, 140, 78), y=0.035)
        z += 7.5
    for i in range(90):  # remendos/buracos
        sc.quad_ground((seeded(i + 2100) - .5) * 8.6, z0 + seeded(i + 2110) * (z1 - z0),
                       .5 + seeded(i) * 1.3, .4 + seeded(i + 3) * .9, (44, 40, 36),
                       y=0.028, yaw=seeded(i + 5) * 3)


def grass(sc, x0, x1, z0, z1, count, avoid=()):
    for i in range(count):
        side = 1 if seeded(i + 101) > .5 else -1
        x = side * (7.1 + seeded(i + 103) ** 1.7 * 26)
        z = z0 + seeded(i + 107) * (z1 - z0)
        if not (x0 < x < x1):
            continue
        if any(abs(x - ax) < aw and abs(z - az) < ad for ax, az, aw, ad in avoid):
            continue
        h = .34 + seeded(i + 31) * .34
        dry = seeded(i + 71)
        base = np.array([30, 52, 30], float)
        tip = np.array([68, 98, 56], float)
        if dry > .72:
            base, tip = np.array([74, 62, 36], float), np.array([150, 128, 78], float)
        for b in range(4):
            ang = seeded(i * 4 + b + 7) * math.pi * 2
            lean = .1 + seeded(i + b + 13) * .22
            bx, bz = x + math.cos(ang) * .12, z + math.sin(ang) * .12
            wdt = .035
            px, pz = -math.sin(ang) * wdt, math.cos(ang) * wdt
            col = tuple(base * .55 + tip * .45)
            sc.poly([(bx - px, 0, bz - pz), (bx + px, 0, bz + pz),
                     (bx + math.cos(ang) * lean, h * (.75 + seeded(b + i) * .3),
                      bz + math.sin(ang) * lean)], col, emissive=.12)


def house(sc, x, z, w, d, h, yaw, wall, lit=True):
    sc.box(x, h / 2, z, w, h, d, wall, yaw=yaw)
    sc.roof(x, h, z, w + 1.2, 2.9, d + 1.2, (52, 50, 58), yaw=yaw)
    fx, fz = math.sin(yaw), math.cos(yaw)      # frente
    rx, rz = math.cos(yaw), -math.sin(yaw)     # direita local
    # varanda
    px, pz = x + fx * (d / 2 + 1.7), z + fz * (d / 2 + 1.7)
    sc.box(px, .28, pz, w * .82, .3, 3.4, (84, 62, 42), yaw=yaw)
    sc.box(px, 3.55, pz, w * .88, .18, 3.8, (58, 56, 62), yaw=yaw)
    for side in (-1, 1):
        sc.box(px + rx * side * w * .38 + fx * 1.4, 1.85, pz + rz * side * w * .38 + fz * 1.4,
               .2, 3.3, .2, (196, 188, 168), yaw=yaw)
    # porta + janelas dos dois andares
    sc.box(x + fx * (d / 2 + .08), 1.45, z + fz * (d / 2 + .08), 1.2, 2.9, .16, (74, 52, 36), yaw=yaw)
    for floor, wy in enumerate((2.55, h - 1.55)):
        for side in (-1, 1):
            wx = x + rx * side * w / 3.1 + fx * (d / 2 + .08)
            wz = z + rz * side * w / 3.1 + fz * (d / 2 + .08)
            on = lit and (floor + (side > 0)) % 2 == 0
            sc.box(wx, wy, wz, 1.25, 1.6, .14,
                   (255, 176, 84) if on else (46, 66, 84), yaw=yaw,
                   emissive=1.15 if on else 0.0)
    # faixa entre andares
    sc.box(x, 3.55, z, w + .18, .22, d + .18, (198, 190, 170), yaw=yaw)


def person(sc, x, z, yaw=0.4):
    # 1,86 m: pernas, jaqueta, cabeça
    sc.box(x - .11, .45, z, .17, .9, .2, (44, 54, 78), yaw=yaw)
    sc.box(x + .11, .45, z, .17, .9, .2, (44, 54, 78), yaw=yaw)
    sc.box(x, 1.22, z, .52, .68, .3, (92, 66, 44), yaw=yaw)
    sc.box(x, 1.72, z, .26, .3, .26, (196, 150, 116), yaw=yaw)


def car(sc, x, z, yaw=0.0):
    sc.box(x, .55, z, 2.0, .62, 5.3, (16, 16, 20), yaw=yaw)
    sc.box(x, 1.12, z - .2, 1.8, .55, 2.6, (22, 26, 34), yaw=yaw)
    for dx, dz in ((-0.95, 1.7), (0.95, 1.7), (-0.95, -1.7), (0.95, -1.7)):
        sc.box(x + dx, .36, z + dz, .3, .72, .72, (10, 10, 12), yaw=yaw)


def render_panel(cam, build):
    sc = Scene(cam)
    build(sc)
    img = Image.new('RGB', (W, H))
    draw = ImageDraw.Draw(img)
    for y in range(H):  # céu noturno
        t = y / H
        draw.line([(0, y), (W, y)], fill=(int(5 + 12 * t), int(9 + 18 * t), int(24 + 30 * t)))
    for i in range(260):  # estrelas
        draw.point((seeded(i + 3) * W, seeded(i + 9) * H * .45), fill=(190, 205, 235))
    for _, pts, col in sorted(sc.items, key=lambda it: -it[0]):
        if len(pts) >= 3:
            draw.polygon(pts, fill=col)
    return img


def panel_diner(sc):
    ground_and_road(sc, -55, 45, -45, 55)
    # diner (parede 5,8 m) + estacionamento + letreiro
    sc.quad_ground(-18, 9, 30, 13, (36, 37, 42), y=0.03)
    sc.box(-20, 2.9, -4, 17, 5.8, 9, (168, 148, 116))
    sc.box(-20, 6.1, -4, 18, .5, 10, (128, 34, 30))
    for wx in (-26.5, -23.5, -16.5, -13.5):
        sc.box(wx, 2.7, .85, 2.7, 2.0, .16, (255, 178, 88), emissive=1.2)
    sc.box(-20, 1.5, .85, 2.0, 3.0, .16, (70, 90, 104), emissive=.25)
    sc.box(-20, 7.7, -2.6, 13, 2.4, .3, (40, 36, 34), emissive=.35)
    sc.box(-20, 7.7, -2.4, 12.2, 1.7, .12, (255, 166, 70), emissive=1.25)
    # casa grande do outro lado da estrada (13,5×12,2, beiral 7,0)
    house(sc, 24, 86 - 118, 13.5, 12.2, 7.0, -math.pi / 2, (172, 160, 140))
    house(sc, -28, 66 - 118, 13.5, 10.8, 6.9, math.pi / 2, (150, 128, 108))
    # trilha de terra da casa até a estrada
    sc.quad_ground(13.5, -32, 12, 1.9, (96, 76, 54), y=0.04)
    grass(sc, -55, 45, -45, 55, 5200, avoid=[(-18, 9, 16, 7), (-20, -4, 10, 6),
                                             (24, -32, 9, 9), (-28, -52, 9, 9)])
    car(sc, -4.8, 15, yaw=0.03)
    person(sc, 3.2, 21)
    person(sc, 4.1, 20.2)


def panel_city(sc):
    ground_and_road(sc, -60, 60, -175, -35)
    # rua da cidade cruzando
    sc.quad_ground(-4, -112, 86, 8, (34, 35, 40), y=0.03)
    # casas maiores dos dois lados (medidas reais do jogo)
    house(sc, 27, -52, 13.5, 12.2, 7.2, -math.pi / 2, (186, 174, 150))
    house(sc, 27, -68, 13.5, 12.2, 7.0, -math.pi / 2, (158, 92, 74))
    house(sc, -25, -104, 12.2, 10.8, 6.8, math.pi / 2, (140, 152, 138), lit=False)
    house(sc, -26, -128, 14.9, 12.2, 8.0, math.pi / 2, (166, 96, 78))
    house(sc, 31, -114, 16.2, 13.5, 8.4, -math.pi / 2, (150, 140, 128), lit=False)
    house(sc, 27, -137, 12.2, 10.8, 6.6, -math.pi / 2, (178, 166, 144))
    # mercado maior à esquerda
    sc.box(-27, 2.75, -78, 11.2, 5.5, 15, (146, 110, 88))
    sc.box(-27, 5.8, -78, 12.4, .5, 16.2, (60, 58, 64))
    sc.box(-21.3, 4.6, -78, .25, 1.5, 10, (120, 84, 44), emissive=.55)
    for wz in (-83, -73):
        sc.box(-21.3, 2.4, wz, .25, 1.9, 1.6, (46, 66, 84))
    # prédios abandonados ao fundo (escala nova)
    for bx, bz, bh in ((-43, -92, 12.4), (-46, -117, 15.2), (-43, -143, 10.5)):
        sc.box(bx, bh / 2, bz, 12, bh, 12, (96, 92, 96))
    for hx, hz in ((27, -52), (27, -68), (-25, -104), (-26, -128), (27, -137)):
        sc.quad_ground(math.copysign(13, hx), hz, 12, 1.9, (96, 76, 54), y=0.04)
    grass(sc, -60, 60, -175, -35, 7000,
          avoid=[(27, -52, 9, 9), (27, -68, 9, 9), (-27, -78, 8, 10),
                 (-25, -104, 8, 8), (31, -114, 10, 10), (-26, -128, 9, 9)])
    person(sc, 2.6, -44)
    car(sc, -3.4, -58, yaw=-0.04)


def main():
    left = render_panel(Camera((4, 4.6, 34), (-14, 2.8, -6)), panel_diner)
    right = render_panel(Camera((7, 5.2, -28), (-5, 3.4, -118)), panel_city)
    out = Image.new('RGB', (W, H // 2 + 54), (8, 10, 18))
    out.paste(left.resize((W // 2, H // 2)), (0, 54))
    out.paste(right.resize((W // 2, H // 2)), (W // 2, 54))
    draw = ImageDraw.Draw(out)
    draw.text((24, 16), "DINER + ESTRADA: grama, acostamento de cascalho, casa de 2 andares",
              fill=(235, 220, 190))
    draw.text((W // 2 + 24, 16), "HOLLOW CREEK: casas maiores (13-16 m, beiral 6,6-8,4 m)",
              fill=(235, 220, 190))
    out = out.filter(ImageFilter.GaussianBlur(.4))
    path = '/home/hatch/workspace/your_files/cena-grama-casas.png'
    out.save(path)
    print(path)


if __name__ == '__main__':
    main()

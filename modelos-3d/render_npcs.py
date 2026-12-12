#!/usr/bin/env python3
"""Prova visual offline dos moradores NPC (sem EGL: painter + PIL).

Geometria real dos modelos procedurais (dump_npcs.ts via bun), com poses/
gestos da animação congelados, em duas fileiras na frente de um diner de
estrada à noite. Saída: ~/workspace/your_files/npcs-cena.png
Uso: python3 modelos-3d/render_npcs.py
"""
import json, math, os, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/home/hatch/workspace/your_files/npcs-cena.png'
W, H = 1680, 980

raw = subprocess.run(['bun', os.path.join(ROOT, 'modelos-3d/dump_npcs.ts')],
                     capture_output=True, text=True, cwd=ROOT, check=True).stdout
data = json.loads(raw)

# ---------- fundo: noite, diner, estrada ----------
img = Image.new('RGB', (W, H), (10, 14, 26))
dr = ImageDraw.Draw(img, 'RGBA')
for y in range(H):
    t = y / H
    dr.line([(0, y), (W, y)], fill=(int(8 + 22 * t), int(12 + 24 * t), int(28 + 30 * t)))
# lua + estrelas
dr.ellipse([W - 240, 50, W - 150, 140], fill=(232, 236, 240))
dr.ellipse([W - 262, 42, W - 182, 132], fill=(16, 22, 42))
rng = np.random.default_rng(7)
for x, y in zip(rng.integers(0, W, 260), rng.integers(0, 380, 260)):
    dr.point((x, y), fill=(200, 210, 230))
# prédio do diner (silhueta c/ janelas acesas e letreiro neon)
bx0, by0, bx1, by1 = 90, 300, W - 90, 700
dr.rectangle([bx0, by0, bx1, by1], fill=(38, 34, 44))
dr.rectangle([bx0 - 24, by0 - 34, bx1 + 24, by0 + 8], fill=(92, 34, 40))
dr.rectangle([bx0 - 24, by0 + 8, bx1 + 24, by0 + 20], fill=(240, 170, 80))
for i in range(7):
    wx = bx0 + 70 + i * 205
    dr.rectangle([wx, by0 + 60, wx + 150, by0 + 240], fill=(250, 196, 110))
    dr.rectangle([wx, by0 + 60, wx + 150, by0 + 240], outline=(20, 18, 24), width=6)
    dr.line([(wx + 75, by0 + 60), (wx + 75, by0 + 240)], fill=(20, 18, 24), width=5)
try:
    font_big = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 54)
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 25)
    font_small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 21)
except OSError:
    font_big = font = font_small = ImageFont.load_default()
dr.rounded_rectangle([W // 2 - 430, 92, W // 2 + 430, 178], 18, fill=(24, 16, 28),
                     outline=(255, 92, 120), width=4)
dr.text((W // 2, 135), 'DINER · ÚLTIMA PARADA', font=font_big, anchor='mm',
        fill=(255, 170, 190))
# chão/estacionamento + faixa da estrada
dr.rectangle([0, 700, W, H], fill=(26, 26, 32))
for i in range(9):
    x = 60 + i * 190
    dr.polygon([(x, 918), (x + 90, 918), (x + 120, 958), (x + 20, 958)], fill=(210, 190, 120))

# ---------- projeção ----------
CAM = np.array([0.0, 2.1, 9.4])
F = 1250.0
def project(v):
    s = F / np.maximum(0.1, CAM[2] - v[:, 2])
    return np.stack([W / 2 + v[:, 0] * s, H * 0.62 - (v[:, 1] - CAM[1]) * s], axis=-1), CAM[2] - v[:, 2]

tris = []
light = np.array([-0.45, 0.75, 0.65]); light /= np.linalg.norm(light)
for mesh in data['meshes']:
    pos = np.array(mesh['pos'], float).reshape(-1, 3)
    idx = np.array(mesh['idx'], int).reshape(-1, 3)
    if len(idx) == 0:
        continue
    c = mesh['color']
    base = np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], float)
    v0, v1, v2 = pos[idx[:, 0]], pos[idx[:, 1]], pos[idx[:, 2]]
    n = np.cross(v1 - v0, v2 - v0)
    ln = np.linalg.norm(n, axis=1, keepdims=True); ln[ln == 0] = 1
    n = n / ln
    shade = 0.34 + 0.78 * np.clip(np.abs(n @ light), 0, 1)
    # luz quente do diner atrás + luar frio na frente
    warm = np.clip(n[:, 2] * -0.5 + 0.5, 0, 1)[:, None] * np.array([1.06, 0.92, 0.74])
    col = np.clip(base[None, :] * shade[:, None] * (0.72 + 0.4 * warm), 0, 255)
    pts, depth = project(pos)
    cent = depth[idx].mean(axis=1)
    for i in range(len(idx)):
        tris.append((cent[i], pts[idx[i]], tuple(col[i].astype(int))))
tris.sort(key=lambda t: -t[0])
for _, pts, col in tris:
    dr.polygon([tuple(p) for p in pts], fill=col)

# sombras suaves no chão (elipses sob cada morador)
# (desenhadas depois: alpha baixo sobre os pés lê como contato)
names = [n['name'] for n in data['names']]
back = names[:7]; front = names[7:]
def caption(x_world, z, text, y_off):
    p, _ = project(np.array([[x_world, 0, z]]))
    dr.text((p[0][0], p[0][1] + y_off), text, font=font_small, anchor='ma',
            fill=(238, 232, 220), stroke_width=3, stroke_fill=(8, 8, 14))
for i, name in enumerate(back):
    caption(-4.8 + i * 1.6, -1.7, name.split()[0], 14)
for i, name in enumerate(front):
    caption(-3 + i * 1.2, 1.05, name.split()[0], 20)
dr.text((36, 42), 'Moradores de Hollow Creek — modelos procedurais + gestos (prova offline)',
        font=font, anchor='lm', fill=(220, 214, 200), stroke_width=3, stroke_fill=(8, 8, 14))

os.makedirs(os.path.dirname(OUT), exist_ok=True)
img.save(OUT)
print('salvo', OUT, img.size, len(tris), 'triângulos')

#!/usr/bin/env python3
"""Skins limpas dos protagonistas (caçador e parceira) sobre as malhas atuais.

Pedido do Paulo (2026-12-12): "refaz essas skin dos personagens principais,
as texturas tá tudo colada pedaços de um canto e outro e o rosto tá muito
feio, refaz no seu estilo até a gente conseguir um modelo melhor".
Referências oficiais novas (frente/costas, render 3D caprichado):
referencias-recortes/{cacador-novo,parceira-nova}-frente-costas.webp —
caçador de óculos escuros, cabelo cacheado curto, jaqueta de couro marrom
gasto, camiseta preta, bandoleira, pochetes, jeans e botas marrons;
parceira de franja, cabelo castanho longo ondulado, xadrez vermelho/
laranja aberto sobre regata marrom, cinto com fivela grande, jeans e
botas marrons de cadarço.

Método (sem remendo): a textura e o UV velhos são descartados. Cada face
é classificada numa região do corpo (rosto, cabelo, pele, jaqueta/xadrez,
camiseta/regata, bandoleira, cinto, pochete, jeans, bota, madeira, aço)
pela posição/normal e pela cor antiga só como dica de identidade da
região; a classificação é suavizada na malha (maioria dos vizinhos +
limpeza de ilhas pequenas) para as fronteiras seguirem a geometria.
Depois cada região ganha UV próprio e consistente — cilíndrico em volta
do corpo/perna (ângulo × altura) para tronco, cabelo, jeans e botas, e
planar para o rosto — apontando para um atlas novo 2048² pintado limpo
por região (rosto desenhado grande e nítido, fios de cabelo verticais,
xadrez regular que dá a volta no corpo, couro gasto, denim com
desbotado e costuras, fivela no centro da frente). Como a cor é função
da posição, não há banda/riscado de projeção nem emenda visível; a
costura do cilindro fica nas costas (tronco/cabelo) e na parte interna
da perna (jeans/bota), com margem pintada em volta dos painéis.

A geometria não muda: mesmos vértices/normais (só duplicados nas
fronteiras de região), mesmas proporções; as pernas da parceira seguem
refeitas em legs.ts no jogo (o GLB abaixo do quadril é recortado lá) e
aqui também são pintadas de jeans/bota limpos por completude.

Uso:
  GT=~/.npm/_npx/<hash>/node_modules/.bin/gltf-transform
  $GT copy modelos-3d/cacador-otimizado.glb /tmp/cacador-dec.glb
  $GT copy modelos-3d/parceira-otimizada.glb /tmp/parceira-dec.glb
  python3 modelos-3d/skins_limpas.py debug /tmp/skins   # regiões coloridas
  python3 modelos-3d/skins_limpas.py build /tmp/skins   # gera *-edit.glb + atlas
  for n in cacador parceira; do
    $GT optimize /tmp/skins/$n-edit.glb modelos-3d/$n-otimizado.glb \
      --compress meshopt --simplify false --join false --flatten false \
      --palette false --instance false --weld true \
      --texture-compress webp --texture-size 2048
  done
  (parceira: saída parceira-otimizada.glb; depois re-embed base64 em
  src/game/scene/glb/data/*.ts e renders com o subcomando render.)
  Passe final 2026-12-12: regiões recuperadas do UV do atlas atual,
  faces grandes de fronteira subdivididas + suavização no grafo soldado,
  overscan dos painéis sobre curvas analíticas (decote/abertura/barra/
  manga/bandoleira/pescoço) e rosto da parceira mais adulto (olho
  amendoado, sobrancelha grossa, lábio cheio). Weld ligado: funde só
  duplicados exatos e compensa a subdivisão.
"""
import io
import json
import math
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, 'modelos-3d')
from corrigir_texturas import Glb, sample  # noqa: E402

ATLAS = 2048
# Painéis do atlas: região -> (x, y, w, h). Painéis cilíndricos têm
# margem horizontal pintada com a continuação do padrão (wrap), para a
# costura nas costas não amostrar o painel vizinho.
PANELS = {
    'face': (0, 0, 512, 640),
    'hair': (512, 0, 512, 640),
    'skin': (1024, 0, 512, 640),
    'strap': (1536, 0, 512, 214),
    'belt': (1536, 214, 512, 213),
    'pouch': (1536, 427, 512, 213),
    'torso': (0, 640, 1024, 640),
    'shirt': (1024, 640, 512, 640),
    'jeans': (1536, 640, 512, 640),
    'boot': (0, 1280, 512, 512),
    'wood': (512, 1280, 512, 512),
    'steel': (1024, 1280, 512, 512),
    'dark': (1536, 1280, 512, 512),
}
CYL = {'hair', 'skin', 'strap', 'belt', 'pouch', 'torso', 'shirt',
       'jeans', 'boot'}
PAD = 36  # margem de wrap dos painéis cilíndricos (px)

REGION_COLORS = {
    'face': (240, 200, 170), 'hair': (70, 45, 30), 'skin': (225, 170, 135),
    'torso': (150, 40, 35), 'shirt': (45, 45, 55), 'strap': (120, 85, 50),
    'belt': (90, 60, 35), 'pouch': (140, 95, 55), 'jeans': (45, 75, 120),
    'boot': (105, 70, 40), 'wood': (150, 100, 60), 'steel': (170, 180, 190),
    'dark': (30, 30, 35),
}


# ------------------------------------------------------------------ malha
class Mesh:
    """Malha mesclada (primitivas juntas) em coordenadas normalizadas.

    X/Z centrados na caixa envolvente e divididos pela altura, T = altura
    relativa (0 pés, 1 topo). `local` guarda as posições no espaço local
    da primeira primitiva (para reescrever o GLB sem mudar o nó)."""

    def __init__(self, path):
        g = Glb(path)
        self.glb = g
        parts = g.parts()
        vs, ns, cs, fs, locals_, uvs = [], [], [], [], [], []
        offset = 0
        # transformada local->mundo da 1ª primitiva (nó único, escala uniforme)
        node0 = g.j['nodes'][g.j['scenes'][g.j.get('scene', 0)]['nodes'][0]]
        s0 = node0.get('scale', [1, 1, 1])[0]
        t0 = np.array(node0.get('translation', [0, 0, 0]), float)
        self.node_scale, self.node_trans = s0, t0
        for pi, (prim, v, n, uv, f) in enumerate(parts):
            vs.append(v)
            ns.append(n)
            cs.append(sample(g.image(pi), uv))
            fs.append(f + offset)
            uvs.append(uv)
            locals_.append((v - t0) / s0)  # mundo -> local da 1ª primitiva
            offset += len(v)
        self.v = np.vstack(vs)
        self.n = np.vstack(ns)
        self.c = np.vstack(cs)
        self.f = np.vstack(fs)
        self.uv = np.vstack(uvs)
        self.local = np.vstack(locals_)
        mn, mx = self.v.min(0), self.v.max(0)
        self.H = mx[1] - mn[1]
        self.X = (self.v[:, 0] - (mn[0] + mx[0]) / 2) / self.H
        self.T = (self.v[:, 1] - mn[1]) / self.H
        self.Z = (self.v[:, 2] - (mn[2] + mx[2]) / 2) / self.H
        # centroides e normais de face
        self.fc = np.stack([self.X[self.f].mean(1), self.T[self.f].mean(1),
                            self.Z[self.f].mean(1)], 1)
        fn = np.cross(self.v[self.f[:, 1]] - self.v[self.f[:, 0]],
                      self.v[self.f[:, 2]] - self.v[self.f[:, 0]])
        self.fn = fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
        self.fcol = self.c[self.f].mean(1)

    def welded_ids(self):
        """Ids de vértice soldados por posição (o GLB otimizado duplica
        vértices nas fronteiras de região; sem soldar, a vizinhança entre
        regiões some e a suavização não enxerga os dentes)."""
        P = np.stack([self.X, self.T, self.Z], 1)
        key = np.round(P / 0.00012).astype(np.int64)
        ids, wid = {}, np.empty(len(P), int)
        for i, k in enumerate(map(tuple, key)):
            wid[i] = ids.setdefault(k, len(ids))
        return wid

    def adjacency(self):
        """Vizinhança de faces por aresta soldada: [(face, comp. aresta)].
        O peso é o comprimento da aresta comum (regularização de fronteira:
        dente curto perde para o lado de aresta longa)."""
        wid = self.welded_ids()
        P = np.stack([self.X, self.T, self.Z], 1)
        rep = {}
        for i, w in enumerate(wid):
            rep.setdefault(int(w), P[i])
        edges = {}
        wf = wid[self.f]
        for fi, tri in enumerate(wf):
            for a, b in ((0, 1), (1, 2), (2, 0)):
                key = (min(tri[a], tri[b]), max(tri[a], tri[b]))
                edges.setdefault(key, []).append(fi)
        adj = [[] for _ in range(len(self.f))]
        for (wa, wb), faces in edges.items():
            length = float(np.linalg.norm(rep[wa] - rep[wb]))
            for a in faces:
                for b in faces:
                    if a != b:
                        adj[a].append((b, length))
        return adj


def smooth_regions(mesh, regions, protect=(), rounds=3, ratio=1.0):
    """Maioria ponderada por aresta + remoção de ilhas pequenas.

    Faces de regiões finas (bandoleira, cinto, lâmina) são protegidas da
    erosão: só mudam se estiverem totalmente isoladas. `ratio` > 1 exige
    vantagem clara do vizinho (não encolhe regiões legítimas)."""
    adj = mesh.adjacency()
    reg = list(regions)
    for _ in range(rounds):
        new = list(reg)
        for i, nb in enumerate(adj):
            if not nb:
                continue
            counts = {}
            for j, length in nb:
                counts[reg[j]] = counts.get(reg[j], 0) + length
            best = max(counts, key=counts.get)
            if counts.get(reg[i], 0) == 0:
                new[i] = best  # ilha de 1 face: sempre limpa
            elif (reg[i] not in protect and best != reg[i]
                    and counts[best] > ratio * counts.get(reg[i], 0)):
                new[i] = best  # fronteira serrilhada: alisa
        reg = new
    # ilhas pequenas (< 40 faces) viram a região vizinha majoritária
    seen = np.zeros(len(reg), bool)
    for i in range(len(reg)):
        if seen[i]:
            continue
        stack, comp = [i], []
        seen[i] = True
        while stack:
            u = stack.pop()
            comp.append(u)
            for w, _ in adj[u]:
                if not seen[w] and reg[w] == reg[i]:
                    seen[w] = True
                    stack.append(w)
        if len(comp) < 40 and reg[i] not in protect:
            counts = {}
            for u in comp:
                for w, length in adj[u]:
                    if reg[w] != reg[i]:
                        counts[reg[w]] = counts.get(reg[w], 0) + length
            if counts:
                best = max(counts, key=counts.get)
                for u in comp:
                    reg[u] = best
    return reg


# ----------------------------------------------------------- classificação
def _features(mesh):
    X, T, Z = mesh.fc[:, 0], mesh.fc[:, 1], mesh.fc[:, 2]
    nx, ny, nz = mesh.fn[:, 0], mesh.fn[:, 1], mesh.fn[:, 2]
    c = mesh.fcol
    lum, sat = c.mean(1), c.max(1) - c.min(1)
    return X, T, Z, nx, ny, nz, c, lum, sat


def classify_cacador(mesh):
    X, T, Z, nx, ny, nz, c, lum, sat = _features(mesh)
    reg = np.full(len(X), '', dtype=object)

    def put(mask, name):
        m = mask & (reg == '')
        reg[m] = name

    brown = (c[:, 0] > c[:, 1] + 12) & (c[:, 1] > c[:, 2] + 4) & (sat > 28)
    skin_c = (lum > 78) & (c[:, 0] - c[:, 2] > 24) & (c[:, 0] >= c[:, 1])
    # espingarda nas costas: diagonal da coronha (alto, +X) ao cano
    # (baixo, -X), sempre atrás do tronco (Z bem negativo) ou acima do ombro
    gun_line = np.abs(T - (0.715 + 1.45 * X))  # reta coronha->cano em (X,T)
    gun_zone = (gun_line < 0.020) & (Z < -0.048) & (T > 0.46) & (T < 1.0)
    put(gun_zone & (T > 0.80), 'wood')                 # coronha
    put(gun_zone & (T > 0.585) & (T <= 0.70), 'wood')   # telha (pump)
    put(gun_zone & (T > 0.70) & (T <= 0.80), 'steel')  # receptor
    put(gun_zone, 'dark')                               # cano
    put((T > 0.85) & (X > 0.068) & (Z < 0.03), 'wood')  # coronha alta
    # mãos no quadril (antes da lâmina, que fica entre elas)
    put((T > 0.485) & (T < 0.60) & (np.abs(X) > 0.080) & (np.abs(X) < 0.16)
        & (Z > 0.055) & (lum > 52) & (c[:, 0] - c[:, 2] > 14), 'skin')
    # adaga/faca na cintura, à frente
    blade = (T > 0.37) & (T < 0.545) & (Z > 0.045) & (np.abs(X) > 0.035) \
        & (np.abs(X) < 0.145)
    put(blade & (lum > 58) & (sat < 40), 'steel')
    put(blade & (T > 0.49) & (lum <= 58) & (np.abs(X) > 0.038)
        & (np.abs(X) < 0.082), 'dark')  # cabos
    # cabeça: rosto planar à frente, cabelo no topo/laterais/costas
    head = (T > 0.842) & (np.abs(X) < 0.066) & (Z > -0.075)
    hairline = 0.946 - 0.55 * np.maximum(0, np.abs(X) - 0.030)  # desce nas têmporas
    put(head & (T >= hairline), 'hair')
    put(head & (lum < 50) & (T > 0.920) & (Z > 0.01), 'hair')
    put(head & (nz > 0.18) & (Z > 0.018) & (np.abs(X) < 0.058), 'face')
    put(head & (np.abs(X) > 0.042) & (T > 0.875) & (T < 0.93)
        & skin_c, 'skin')                                # orelhas
    put(head & (T > 0.885), 'hair')                      # laterais/costas
    put(head & (T > 0.845) & (Z > -0.012) & (nz > 0.02) & (np.abs(X) < 0.060), 'face')
    # pescoço
    put((T > 0.818) & (T <= 0.862) & (np.abs(X) < 0.036) & (Z > 0.008)
        & (nz > -0.35) & (lum > 18), 'skin')
    # bandoleira: faixa diagonal no peito (ombro +X -> quadril -X)
    strap_line = np.abs(T - (0.69 + 1.62 * X))
    put((strap_line < 0.0145) & (Z > 0.038) & (T > 0.52) & (T < 0.855)
        & (np.abs(X) < 0.115), 'strap')
    # pochetes e cinto
    put((T > 0.468) & (T < 0.552) & (np.abs(X) > 0.050) & (np.abs(X) < 0.135)
        & (Z > 0.045) & (lum < 130), 'pouch')
    put((T > 0.502) & (T < 0.545) & (np.abs(X) < 0.055) & (Z > 0.035), 'belt')
    # camiseta preta: centro da frente entre as lapelas
    shirt_half = 0.052 + 0.05 * np.clip((0.80 - T) / 0.3, 0, 1)
    put((T > 0.525) & (T < 0.838) & (Z > 0.030) & (np.abs(X) < shirt_half)
        & (lum < 78), 'shirt')
    put((T > 0.60) & (T < 0.828) & (Z > 0.045) & (np.abs(X) < 0.040), 'shirt')
    # jaqueta: tronco e mangas (barra desce até ~T.47 nas costas/laterais)
    put((T > 0.545) & (T < 0.885), 'torso')
    put((T > 0.455) & (T <= 0.545) & (c[:, 2] < c[:, 0] + 6), 'torso')
    # jeans e botas
    put(T < 0.098, 'boot')
    put(T < 0.53, 'jeans')
    put(reg == '', 'torso')
    return smooth_regions(mesh, reg, protect=('strap', 'belt'))


def classify_parceira(mesh):
    X, T, Z, nx, ny, nz, c, lum, sat = _features(mesh)
    reg = np.full(len(X), '', dtype=object)

    def put(mask, name):
        m = mask & (reg == '')
        reg[m] = name

    # cabelo: castanho escuro pouco saturado (xadrez/regata são bem
    # mais vermelhos; pele é mais clara)
    hair_c = (lum < 108) & (c[:, 0] - c[:, 2] < 48) & (sat < 58) \
        & (c[:, 0] >= c[:, 2])
    skin_c = (lum > 92) & (c[:, 0] - c[:, 2] > 30) & (c[:, 0] >= c[:, 1])
    # cabeça e franja
    head = (T > 0.828) & (np.abs(X) < 0.082) & (Z > -0.085)
    fringe = 0.934 - 0.35 * np.maximum(0, np.abs(X) - 0.034)
    put(head & (T >= fringe), 'hair')
    put(head & (nz > 0.12) & (Z > 0.020) & (np.abs(X) < 0.050)
        & (T < fringe), 'face')
    put(head & (np.abs(X) >= 0.046), 'hair')             # laterais do cabelo
    put(head & (T > 0.855), 'hair')                      # costas da cabeça
    put(head & (Z > 0.01) & (np.abs(X) < 0.048), 'face')
    # cabelo longo: costas até ~T.64 e mechas da frente sobre o peito
    put((T > 0.62) & (T <= 0.90) & (Z < -0.018) & (np.abs(X) < 0.115)
        & hair_c, 'hair')
    put((T > 0.66) & (T <= 0.90) & (Z > 0.004) & (X < -0.050)
        & (X > -0.125) & (lum < 118) & (c[:, 0] - c[:, 2] < 70)
        & (c[:, 0] < 150), 'hair')   # mecha da frente (lado da malha)
    put((T > 0.76) & (T <= 0.90) & (Z > 0.004) & (X > 0.050)
        & (X < 0.125) & hair_c, 'hair')
    put((T > 0.78) & (np.abs(X) > 0.055) & (np.abs(X) < 0.13) & hair_c, 'hair')
    # pescoço e colo
    put((T > 0.755) & (T <= 0.855) & (np.abs(X) < 0.048) & (Z > 0.008)
        & skin_c, 'skin')
    put((T > 0.80) & (T <= 0.86) & (np.abs(X) < 0.036) & (Z > -0.02), 'skin')
    # antebraços e mãos (manga arregaçada até o cotovelo)
    put((T > 0.50) & (T < 0.645) & (np.abs(X) > 0.072) & skin_c
        & (sat < 98) & (lum > 100), 'skin')
    put((T > 0.52) & (T < 0.615) & (np.abs(X) > 0.075) & (np.abs(X) < 0.145)
        & (Z > 0.005) & (lum > 88) & (c[:, 0] - c[:, 2] > 26)
        & (sat < 105), 'skin')
    # cinto com fivela
    put((T > 0.568) & (T < 0.602) & (np.abs(X) < 0.084) & (Z > -0.030), 'belt')
    # regata marrom: centro da frente
    tank_half = 0.058 + 0.02 * np.clip((0.78 - T) / 0.2, 0, 1)
    neckline = 0.778 + 0.85 * np.abs(X)                  # decote em V da regata
    put((T > 0.585) & (T < neckline) & (Z > 0.012) & (np.abs(X) < tank_half)
        & (c[:, 0] - c[:, 2] > 34) & (lum > 48) & (lum < 165), 'shirt')
    put((T > 0.60) & (T < 0.772) & (Z > 0.028) & (np.abs(X) < 0.042), 'shirt')
    # xadrez: tronco, mangas e barra (laterais descem; centro é jeans)
    put((T > 0.545) & (T < 0.865), 'torso')
    put((T > 0.45) & (T <= 0.545) & (np.abs(X) > 0.062), 'torso')
    put((T > 0.45) & (T <= 0.545) & (c[:, 0] - c[:, 2] > 30), 'torso')
    # jeans (quadril visível; abaixo do corte as pernas são de legs.ts)
    put(T < 0.155, 'boot')
    put(T < 0.585, 'jeans')
    put(reg == '', 'torso')
    return smooth_regions(mesh, reg, protect=('belt',))


# ------------------------------------------- fronteiras suaves (passe final)
# Curvas analíticas das fronteiras visíveis, em (phi, T): phi = ângulo em
# volta do corpo (0 = frente, ±90 = lateral, 180 = costas). A mesma curva
# manda na reclassificação das faces subdivididas e no overscan dos
# painéis (paint_atlas): a borda visível segue a curva, não o dente da
# triangulação nem o ruído da cor antiga.
def _curve(abs_phi_deg, knots):
    """Interpola knots [(phi, valor)] com suavização (smoothstep)."""
    x = np.clip(np.asarray(abs_phi_deg, float), knots[0][0], knots[-1][0])
    out = np.full(x.shape, knots[-1][1], float)
    for (x0, y0), (x1, y1) in zip(knots, knots[1:]):
        t = np.clip((x - x0) / (x1 - x0), 0, 1)
        t = t * t * (3 - 2 * t)
        out = np.where((x >= x0) & (x <= x1), y0 + (y1 - y0) * t, out)
    return out


def desired_region(char, phi_deg, T):
    """Região que a superfície do tronco deveria ter em (phi, T).

    Só vale para o tronco/mangas; cabelo, rosto, mãos, arma e pernas
    ficam fora (quem chama restringe a zona)."""
    phi = np.asarray(phi_deg, float)
    T = np.asarray(T, float)
    aphi = np.abs(phi)
    reg = np.full(phi.shape, 'torso', dtype=object)
    if char == 'parceira':
        opening = 56 - 20 * np.clip((T - 0.52) / 0.33, 0, 1)   # abertura xadrez
        neckline = 0.765 + 0.00105 * aphi                        # decote V regata
        hem = _curve(aphi, [(0, 0.572), (45, 0.540), (70, 0.462),
                            (90, 0.478), (135, 0.484), (180, 0.488)])
        reg[(T < hem)] = 'jeans'
        reg[(aphi < opening) & (T >= 0.585) & (T <= neckline)] = 'shirt'
        reg[(aphi < opening) & (T > neckline) & (T < 0.87)] = 'skin'
        reg[(aphi < 44) & (T > 0.805) & (T < 0.87)] = 'skin'  # colo/gola
        reg[(aphi >= 80) & (aphi <= 122) & (T >= 0.585) & (T < 0.640)] = 'skin'
        reg[(aphi < 56) & (T >= 0.568) & (T <= 0.602)] = 'belt'
    else:
        opening = 54 - 10 * np.clip((T - 0.55) / 0.29, 0, 1)   # lapelas
        hem = _curve(aphi, [(0, 0.535), (45, 0.505), (70, 0.490),
                            (90, 0.480), (135, 0.470), (180, 0.468)])
        reg[(T < hem)] = 'jeans'
        reg[(aphi < opening) & (T >= 0.530)] = 'shirt'
        reg[(aphi < 32) & (T > 0.816) & (T < 0.875)] = 'skin'   # pescoço
        reg[(T >= 0.488) & (T <= 0.545) & (aphi >= 32) & (aphi <= 68)] = 'pouch'
        reg[(aphi < 30) & (T >= 0.502) & (T <= 0.545)] = 'belt'
        strap_c = 0.695 + 0.165 * np.sin(np.radians(phi))        # bandoleira
        reg[(aphi < 80) & (T >= 0.52) & (T <= 0.86)
            & (np.abs(T - strap_c) < 0.023)] = 'strap'
    return reg


def regions_from_uv(mesh):
    """Recupera as regiões do atlas atual (UV -> painel), se o GLB já é
    uma skin limpa nossa. Devolve None para textura antiga (classificar
    pela cor/posição, como antes)."""
    px, py = mesh.uv[:, 0] * ATLAS, mesh.uv[:, 1] * ATLAS
    vreg = np.full(len(px), '', dtype=object)
    for region, (x, y, w, h) in PANELS.items():
        vreg[(px >= x) & (px < x + w) & (py >= y) & (py < y + h)] = region
    if (vreg == '').mean() > 0.02:
        return None
    reg = []
    for tri in mesh.f:
        vals = list(vreg[tri])
        reg.append(max(set(vals), key=vals.count))
    reg = np.array(reg, dtype=object)
    T, X = mesh.fc[:, 1], mesh.fc[:, 0]
    checks = [('face', (T > 0.80) & (np.abs(X) < 0.075)),
              ('hair', T > 0.52), ('boot', T < 0.28),
              ('jeans', T < 0.68), ('torso', T > 0.38)]
    for region, ok in checks:
        sel = reg == region
        if sel.sum() < 80 or ok[sel].mean() < 0.88:
            return None
    return list(reg)


def subdivide_faces(mesh, regions, mask):
    """Subdivide as faces marcadas em 4 (pontos médios, forma idêntica).

    Só as faces de fronteira: o dente fica com metade do tamanho e a
    reclassificação pela curva passa a mandar na borda."""
    import copy
    wid = mesh.welded_ids()
    v, n, local, c = [list(a) for a in (mesh.v, mesh.n, mesh.local, mesh.c)]
    X, T, Z = list(mesh.X), list(mesh.T), list(mesh.Z)
    mid = {}

    def midpoint(a, b):
        key = tuple(sorted((int(wid[a]), int(wid[b]))))
        got = mid.get(key)
        if got is None:
            got = len(v)
            mid[key] = got
            v.append((mesh.v[a] + mesh.v[b]) / 2)
            nv = mesh.n[a] + mesh.n[b]
            n.append(nv / max(np.linalg.norm(nv), 1e-12))
            local.append((mesh.local[a] + mesh.local[b]) / 2)
            c.append((mesh.c[a] + mesh.c[b]) / 2)
            X.append((mesh.X[a] + mesh.X[b]) / 2)
            T.append((mesh.T[a] + mesh.T[b]) / 2)
            Z.append((mesh.Z[a] + mesh.Z[b]) / 2)
        return got

    faces, reg = [], []
    for fi, tri in enumerate(mesh.f):
        a, b, cc = (int(tri[0]), int(tri[1]), int(tri[2]))
        if not mask[fi]:
            faces.append((a, b, cc))
            reg.append(regions[fi])
            continue
        m01, m12, m20 = midpoint(a, b), midpoint(b, cc), midpoint(cc, a)
        for sub in ((a, m01, m20), (m01, b, m12), (m20, m12, cc),
                    (m01, m12, m20)):
            faces.append(sub)
            reg.append(regions[fi])
    out = copy.copy(mesh)
    out.v, out.n = np.array(v), np.array(n)
    out.local, out.c = np.array(local), np.array(c)
    out.X, out.T, out.Z = np.array(X), np.array(T), np.array(Z)
    out.f = np.array(faces)
    out.uv = np.zeros((len(out.v), 2))
    out.fc = np.stack([out.X[out.f].mean(1), out.T[out.f].mean(1),
                       out.Z[out.f].mean(1)], 1)
    fn = np.cross(out.v[out.f[:, 1]] - out.v[out.f[:, 0]],
                  out.v[out.f[:, 2]] - out.v[out.f[:, 0]])
    out.fn = fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    out.fcol = out.c[out.f].mean(1)
    return out, reg


_BOUNDARY_PAIRS = {
    'parceira': {tuple(sorted(p)) for p in [
        ('torso', 'shirt'), ('torso', 'skin'), ('shirt', 'skin'),
        ('torso', 'jeans'), ('belt', 'torso'), ('belt', 'shirt'),
        ('belt', 'jeans'), ('belt', 'skin'), ('hair', 'torso'),
        ('hair', 'shirt')]},
    'cacador': {tuple(sorted(p)) for p in [
        ('torso', 'shirt'), ('torso', 'skin'), ('shirt', 'skin'),
        ('torso', 'jeans'), ('shirt', 'jeans'), ('strap', 'torso'),
        ('strap', 'shirt'), ('strap', 'pouch'), ('strap', 'skin'),
        ('belt', 'shirt'), ('belt', 'torso'), ('belt', 'jeans'),
        ('pouch', 'torso'), ('pouch', 'shirt'), ('pouch', 'skin'),
        ('pouch', 'jeans'), ('face', 'torso'), ('face', 'shirt'),
        ('face', 'skin'), ('hair', 'torso'), ('boot', 'jeans')]},
}


def refine_boundaries(mesh, char, regions):
    """Passe final: subdivide só as faces grandes de fronteira e suaviza
    a classificação no grafo soldado, sem erodir regiões finas.

    A borda visível da frente (decote, abertura, barra, bandoleira,
    pescoço) é definida pelo overscan dos painéis sobre as curvas de
    desired_region(); aqui só encolhe o dente onde o painel não pode
    distinguir as partes (manga×antebraço, mecha, barra lateral)."""
    protect = ('face', 'hair', 'strap', 'belt', 'wood', 'steel', 'dark')
    for _ in range(2):
        adj = mesh.adjacency()
        pairs = _BOUNDARY_PAIRS[char]
        P = np.stack([mesh.X, mesh.T, mesh.Z], 1)
        edge = np.max([np.linalg.norm(P[mesh.f[:, a]] - P[mesh.f[:, b]],
                                      axis=1)
                       for a, b in ((0, 1), (1, 2), (2, 0))], axis=0)
        mask = np.zeros(len(regions), bool)
        for i, nb in enumerate(adj):
            if edge[i] <= (0.0042 if char == 'parceira' else 0.0062):
                continue
            for j, _ in nb:
                if tuple(sorted((regions[i], regions[j]))) in pairs:
                    mask[i] = True
                    break
        if not mask.any():
            break
        mesh, regions = subdivide_faces(mesh, regions, mask)
        regions = smooth_regions(mesh, regions, protect=protect,
                                 rounds=2, ratio=1.5)
    return mesh, regions


# --------------------------------------------------------------------- UV
# Faixas de altura (T) de cada painel cilíndrico, por personagem:
# v = (topo - T) / (topo - base), limitado a [0, 1].
T_RANGES = {
    'cacador': {'hair': (0.83, 1.005), 'skin': (0.44, 0.89),
                'strap': (0.48, 0.88), 'belt': (0.46, 0.58),
                'pouch': (0.43, 0.58), 'torso': (0.47, 0.89),
                'shirt': (0.49, 0.87), 'jeans': (0.05, 0.55),
                'boot': (-0.01, 0.17)},
    'parceira': {'hair': (0.58, 1.005), 'skin': (0.48, 0.88),
                 'strap': (0.48, 0.88), 'belt': (0.52, 0.65),
                 'pouch': (0.43, 0.58), 'torso': (0.44, 0.87),
                 'shirt': (0.55, 0.85), 'jeans': (0.08, 0.62),
                 'boot': (-0.01, 0.24)},
}
# Rosto planar: (centro X, meia-largura, T base, T topo)
FACE_BOX = {'cacador': (0.0, 0.060, 0.842, 0.956),
            'parceira': (0.0, 0.057, 0.830, 0.946)}
LEG_CX = {'cacador': 0.056, 'parceira': 0.050}


def region_uv(char, region, X, T, Z):
    """UV (0..1 dentro do painel) de pontos (X, T, Z) de uma região.

    Cilíndrico: u pelo ângulo em volta do eixo do corpo (0 = costas,
    0.5 = frente) ou da perna (0 = parte interna, 0.25 = frente,
    0.5 = lateral externa, 0.75 = costas; perna esquerda espelhada para
    as duas compartilharem o painel)."""
    X = np.asarray(X, float)
    T = np.asarray(T, float)
    Z = np.asarray(Z, float)
    if region == 'face':
        cx, hw, tb, tt = FACE_BOX[char]
        u = 0.5 + (X - cx) / (2 * hw)
        v = (tt - T) / (tt - tb)
        return np.clip(u, 0.01, 0.99), np.clip(v, 0.01, 0.99)
    if region in ('wood', 'steel', 'dark'):
        u = 0.5 + X / 0.46
        v = (1.0 - T) / 0.68
        return np.clip(u, 0.02, 0.98), np.clip(v, 0.02, 0.98)
    tb, tt = T_RANGES[char][region]
    v = np.clip((tt - T) / (tt - tb), 0.0, 1.0)
    if region in ('jeans', 'boot') and char == 'cacador':
        side = np.where(X >= 0, 1.0, -1.0)
        dx = (X - side * LEG_CX[char]) * side  # espelha a perna esquerda
        phi = np.arctan2(dx, Z - 0.0)          # 0 frente, +90 lateral ext.
        u = (phi + math.pi / 2) / (2 * math.pi)
    elif region in ('jeans', 'boot'):
        # parceira: quadril em volta do corpo (pernas são de legs.ts)
        phi = np.arctan2(X, Z + 0.01)
        u = (phi + math.pi) / (2 * math.pi)    # 0.5 frente
        if region == 'boot':
            side = np.where(X >= 0, 1.0, -1.0)
            dx = (X - side * LEG_CX[char]) * side
            phi = np.arctan2(dx, Z)
            u = (phi + math.pi / 2) / (2 * math.pi)
    else:
        az = 0.0 if char == 'cacador' else -0.008
        phi = np.arctan2(X, Z - az)
        u = (phi + math.pi) / (2 * math.pi)    # 0/1 costas, 0.5 frente
    return u, v


def atlas_uv(region, u, v):
    """UV do painel -> UV do atlas, com margem de wrap nos cilíndricos."""
    x, y, w, h = PANELS[region]
    if region in CYL:
        px = x + PAD + u * (w - 2 * PAD)
    else:
        px = x + 8 + u * (w - 16)
    py = y + 8 + np.clip(v, 0, 1) * (h - 16)
    return (np.clip(px, 2, ATLAS - 2) / ATLAS,
            np.clip(py, 2, ATLAS - 2) / ATLAS)


def build_uv(mesh, char, regions):
    """Duplica vértices nas fronteiras de região e na costura cilíndrica.

    Devolve (posições locais, normais, uv do atlas, índices)."""
    X, T, Z = mesh.X, mesh.T, mesh.Z
    vert_map = {}
    pos, nrm, uv, orig = [], [], [], []
    index = np.zeros(len(mesh.f) * 3, dtype=np.uint32)
    for fi, tri in enumerate(mesh.f):
        region = regions[fi]
        cu, cv = region_uv(char, region, X[tri], T[tri], Z[tri])
        if region in CYL:
            # desembrulha u em volta do centroide da face (costura)
            cu = cu + np.round(cu.mean() - cu)
        for k in range(3):
            vi = int(tri[k])
            shift = int(round(cu[k] - (cu[k] % 1.0))) if region in CYL else 0
            key = (vi, region, shift)
            got = vert_map.get(key)
            if got is None:
                got = len(pos)
                vert_map[key] = got
                pos.append(mesh.local[vi])
                nrm.append(mesh.n[vi])
                orig.append(vi)
                au, av = atlas_uv(region, cu[k], cv[k])
                uv.append((au, av))
            index[fi * 3 + k] = got
    return (np.array(pos, np.float32), np.array(nrm, np.float32),
            np.array(uv, np.float32), index, np.array(orig))


# ----------------------------------------------------------------- render
def render_parts(parts, yaw_deg=0, W=640, H=800, center=None, scale=None):
    """Rasterizador software (z-buffer, textura baricêntrica).

    parts: dicts v (mundo), n, uv, f, tex (array HxWx3 ou None) e
    col (cor por vértice ou None) / fcol (cor por face ou None).
    center/scale permitem fechar no rosto: center=(x, y) em metros do
    mundo normalizado e scale = pixels por metro."""
    yaw = math.radians(yaw_deg)
    R = np.array([[math.cos(yaw), 0, math.sin(yaw)], [0, 1, 0],
                  [-math.sin(yaw), 0, math.cos(yaw)]])
    if center is None:
        allv = np.vstack([p['v'] @ R.T for p in parts])
        mn, mx = allv.min(0), allv.max(0)
        scale = min((W - 36) / (mx[0] - mn[0]), (H - 36) / (mx[1] - mn[1]))
        center = ((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2)
    img = np.tile(np.array([26., 28, 38]), (H, W, 1))
    zbuf = np.full((H, W), -1e18)
    light = np.array([.45, .75, .65])
    light /= np.linalg.norm(light)
    back = np.array([-.3, .5, -.8])
    back /= np.linalg.norm(back)
    for p in parts:
        vr = p['v'] @ R.T
        nr = p['n'] @ R.T
        nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-12)
        shade_v = np.maximum(.42 + .58 * np.clip(nr @ light, 0, 1),
                             .34 + .42 * np.clip(nr @ back, 0, 1))
        sx = (vr[:, 0] - center[0]) * scale + W / 2
        sy = H / 2 - (vr[:, 1] - center[1]) * scale
        sz, uv, tex = vr[:, 2], p['uv'], p.get('tex')
        col, fcol = p.get('col'), p.get('fcol')
        for fi, tri in enumerate(p['f']):
            x, y = sx[tri], sy[tri]
            x0, x1 = int(max(0, x.min())), int(min(W - 1, math.ceil(x.max())))
            y0, y1 = int(max(0, y.min())), int(min(H - 1, math.ceil(y.max())))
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
            elif fcol is not None:
                c = np.broadcast_to(fcol[fi], (y1 - y0 + 1, x1 - x0 + 1, 3))
            else:
                c = (w0[..., None] * col[tri[0]] + w1[..., None] * col[tri[1]]
                     + w2[..., None] * col[tri[2]])
            img[y0:y1 + 1, x0:x1 + 1][upd] = (c * sh[..., None])[upd]
            sub[upd] = z[upd]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def normalized_world(mesh, height_m):
    """Posições em metros (pés no chão, centrado), como o jogo normaliza."""
    mn, mx = mesh.v.min(0), mesh.v.max(0)
    s = height_m / (mx[1] - mn[1])
    off = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
    return (mesh.v - off) * s


def parceira_legs_part(height_m=1.68):
    """Pernas refeitas de legs.ts (como no jogo), para os renders."""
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
    return dict(v=v, n=n, uv=np.zeros((len(v), 2)), f=f, tex=None,
                col=np.array(g['colors']).reshape(-1, 3) * 255, fcol=None)


def crop_parceira_legs(part, height_m=1.68):
    """Recorta a malha original abaixo do quadril (cropLegTriangles)."""
    v, f = part['v'], part['f']
    cent = v[f].mean(1)
    keep = ~((v[f][:, :, 1].min(1) < 0.47 * height_m)
             & (np.abs(cent[:, 0]) < 0.135 * height_m))
    out = dict(part)
    out['f'] = f[keep]
    if part.get('fcol') is not None:
        out['fcol'] = part['fcol'][keep]
    return out


CHARS = {'cacador': (classify_cacador, 1.86), 'parceira': (classify_parceira, 1.68)}


def load_char(base, char):
    mesh = Mesh(f'{base}/{char}-dec.glb')
    classify, height = CHARS[char]
    regions = regions_from_uv(mesh)
    if regions is None:
        regions = classify(mesh)
    mesh, regions = refine_boundaries(mesh, char, regions)
    counts = {}
    for r in regions:
        counts[r] = counts.get(r, 0) + 1
    print(char, 'faces', len(regions), counts)
    return mesh, regions, height


def debug(base, out):
    for char in CHARS:
        mesh, regions, height = load_char(base, char)
        fcol = np.array([REGION_COLORS[r] for r in regions], float)
        part = dict(v=normalized_world(mesh, height), n=mesh.n,
                    uv=np.zeros((len(mesh.v), 2)), f=mesh.f, tex=None,
                    col=None, fcol=fcol)
        parts = [part]
        if char == 'parceira':
            parts = [crop_parceira_legs(part), parceira_legs_part()]
        for view, yaw in [('frente', 0), ('costas', 180), ('lado', 90)]:
            render_parts(parts, yaw).save(f'{out}/{char}-regioes-{view}.png')
        # rosto de perto: centro na altura da cabeça
        render_parts(parts, 0, 640, 640,
                     center=(0, height * 0.915), scale=640 / (height * 0.30)
                     ).save(f'{out}/{char}-regioes-rosto.png')
        print('debug', char, 'ok')


def build(base, out):
    """Gera {char}-edit.glb (malha atual + atlas novo) e {char}-atlas.png."""
    for char in CHARS:
        mesh, regions, height = load_char(base, char)
        atlas = paint_atlas(char)
        to_img(atlas).save(f'{out}/{char}-atlas.png')
        pos, nrm, uv, index, orig = build_uv(mesh, char, regions)
        print(char, 'vértices', len(mesh.v), '->', len(pos))
        g = mesh.glb
        prim = g.j['meshes'][0]['primitives'][0]
        g.set_accessor(prim['attributes']['POSITION'], pos, 5126, 'VEC3')
        g.set_accessor(prim['attributes']['NORMAL'], nrm, 5126, 'VEC3')
        g.set_accessor(prim['attributes']['TEXCOORD_0'], uv, 5126, 'VEC2')
        g.set_accessor(prim['indices'], index, 5125, 'SCALAR')
        g.set_image(0, atlas)
        # uma primitiva/material/textura só (parceira tinha frente+costas)
        g.j['meshes'] = [g.j['meshes'][0]]
        g.j['nodes'] = [g.j['nodes'][0]]
        g.j['scenes'][g.j.get('scene', 0)]['nodes'] = [0]
        g.j['materials'] = [g.j['materials'][0]]
        g.j['textures'] = [g.j['textures'][0]]
        g.j['images'] = [g.j['images'][0]]
        g.j['textures'][0] = {'source': 0}
        prim['material'] = 0
        pbr = g.j['materials'][0]['pbrMetallicRoughness']
        pbr['baseColorTexture'] = {'index': 0}
        pbr.pop('metallicRoughnessTexture', None)
        pbr['metallicFactor'] = 0.0
        pbr['roughnessFactor'] = 0.74
        g.j['extensionsUsed'] = []
        g.j.pop('extensionsRequired', None)
        g.save(f'{out}/{char}-edit.glb')
        print('salvo', f'{out}/{char}-edit.glb')


def render_final(base, out):
    """Renders frente/costas/rosto a partir dos GLBs decodificados já
    otimizados ({char}-final-dec.glb), parceira com pernas de legs.ts."""
    for char in CHARS:
        mesh = Mesh(f'{base}/{char}-final-dec.glb')
        height = CHARS[char][1]
        # textura única do atlas
        g = mesh.glb
        tex = g.image(0)
        part = dict(v=normalized_world(mesh, height), n=mesh.n,
                    uv=None, f=mesh.f, tex=tex, col=None, fcol=None)
        # UV por vértice da primitiva única
        prim = g.parts()[0]
        part['uv'] = prim[3]
        parts = [part]
        if char == 'parceira':
            parts = [crop_parceira_legs(part), parceira_legs_part()]
        for view, yaw in [('frente', 0), ('costas', 180)]:
            render_parts(parts, yaw).save(f'{out}/{char}-{view}.png')
            print(f'{out}/{char}-{view}.png')
        render_parts(parts, 0, 640, 640, center=(0, height * 0.912),
                     scale=640 / (height * 0.27)).save(f'{out}/{char}-rosto.png')
        print(f'{out}/{char}-rosto.png')



# ---------------------------------------------------------------- pintura
def value_noise(h, w, cell_y, cell_x, seed, wrap_x_period=None):
    """Ruído de valor suave 0..1; periódico em x se wrap_x_period dado
    (largura do período em px — painéis cilíndricos não têm emenda)."""
    rng = np.random.default_rng(seed)
    gh = int(h / cell_y) + 3
    if wrap_x_period:
        gw = max(2, int(round(wrap_x_period / cell_x)))
        grid = rng.random((gh, gw))
        xs = (np.arange(w) % wrap_x_period) / wrap_x_period * gw
    else:
        gw = int(w / cell_x) + 3
        grid = rng.random((gh, gw))
        xs = np.arange(w) / cell_x
    ys = np.arange(h) / cell_y
    x0 = np.floor(xs).astype(int)
    y0 = np.floor(ys).astype(int)
    fx = xs - x0
    fy = ys - y0
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    if wrap_x_period:
        xa, xb = x0 % gw, (x0 + 1) % gw
    else:
        xa, xb = np.clip(x0, 0, gw - 1), np.clip(x0 + 1, 0, gw - 1)
    ya, yb = np.clip(y0, 0, gh - 1), np.clip(y0 + 1, 0, gh - 1)
    top = grid[np.ix_(ya, xa)] * (1 - fx) + grid[np.ix_(ya, xb)] * fx
    bot = grid[np.ix_(yb, xa)] * (1 - fx) + grid[np.ix_(yb, xb)] * fx
    return top * (1 - fy[:, None]) + bot * fy[:, None]


def fbm(h, w, seed, wrap=None, base=90):
    n = (0.55 * value_noise(h, w, base, base, seed, wrap)
         + 0.30 * value_noise(h, w, base / 2.7, base / 2.7, seed + 1, wrap)
         + 0.15 * value_noise(h, w, base / 7, base / 7, seed + 2, wrap))
    return n / n.max()


def mixc(a, b, t):
    return np.array(a, float) + (np.array(b, float) - np.array(a, float)) \
        * np.asarray(t)[..., None]


def shade(arr, factor):
    return arr * np.asarray(factor)[..., None]


def panel_coords(char, region):
    """Grades (u, v, T, phi) do painel; u periódico fora de [0,1] nas
    margens de wrap dos painéis cilíndricos."""
    x, y, w, h = PANELS[region]
    if region in CYL:
        u = (np.arange(w) - PAD) / (w - 2 * PAD)
    else:
        u = (np.arange(w) - 8) / (w - 16)
    v = (np.arange(h) - 8) / (h - 16)
    U, V = np.meshgrid(u, v)
    if region in T_RANGES[char]:
        tb, tt = T_RANGES[char][region]
        T = tt - V * (tt - tb)
    else:
        T = 1.0 - V * 0.68
    if region in ('jeans', 'boot') and not (char == 'parceira' and region == 'jeans'):
        phi = U * 2 * math.pi - math.pi / 2   # 0 frente, +90 lateral ext.
    else:
        phi = (U - 0.5) * 2 * math.pi         # 0 frente, ±180 costas
    return U, V, T, phi


def to_img(arr):
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def from_img(im):
    return np.asarray(im.convert('RGB'), float)


def draw_wrap(im, region, fn):
    """Desenha fn(draw, dx) também deslocado ±período (painel cilíndrico)."""
    x, y, w, h = PANELS[region]
    period = w - 2 * PAD if region in CYL else 0
    d = ImageDraw.Draw(im, 'RGBA')
    for dx in ([-period, 0, period] if period else [0]):
        fn(d, dx)
    return im


def px_of(char, region, phi_deg=None, t=None, u=None):
    """Posição em px no painel a partir de ângulo (graus, 0=frente) e T."""
    x, y, w, h = PANELS[region]
    if u is None:
        if region in ('jeans', 'boot') and not (char == 'parceira' and region == 'jeans'):
            u = (math.radians(phi_deg) + math.pi / 2) / (2 * math.pi)
        else:
            u = 0.5 + math.radians(phi_deg) / (2 * math.pi)
    tb, tt = T_RANGES[char][region]
    v = (tt - t) / (tt - tb)
    return PAD + u * (w - 2 * PAD), 8 + v * (h - 16)


def stitch_line(d, pts, color, width=2, dash=7, gap=5):
    for a, b in zip(pts, pts[1:]):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        steps = max(1, int(length / (dash + gap)))
        for i in range(steps + 1):
            t0 = i / (steps + 1)
            t1 = min(1, t0 + dash / max(length, 1))
            d.line([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0,
                    a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
                   fill=color, width=width)


SKIN_TONE = {'cacador': (196, 146, 112), 'parceira': (216, 162, 126)}
SKIN_SHADOW = {'cacador': (158, 110, 82), 'parceira': (186, 132, 102)}


def paint_hair(char):
    region = 'hair'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    if char == 'parceira':
        wave = 0.010 * np.sin(2 * math.pi * (2.2 * V + 3 * U)) \
            + 0.006 * np.sin(2 * math.pi * (4.1 * V - 7 * U))
        strands = 0.5 + 0.5 * np.sin(2 * math.pi * (54 * (U + wave)))
        fine = 0.5 + 0.5 * np.sin(2 * math.pi * (190 * (U + wave * 1.4)))
        shine = np.exp(-((V - 0.30) / 0.20) ** 2) * 0.55 \
            + np.exp(-((V - 0.62) / 0.16) ** 2) * 0.30
        light = 0.66 + 0.16 * strands ** 1.7 + 0.05 * fine + shine * strands * 0.45
        light *= 1.10 - 0.42 * V
        light *= 0.88 + 0.24 * fbm(h, w, 11, period, 70)
        arr = shade(np.tile(np.array([62., 40, 28]), (h, w, 1)), light)
        arr = mixc(arr, (122, 82, 54), np.clip(strands - 0.86, 0, 1) * shine * 0.8)
    else:
        curl = fbm(h, w, 21, period, 26)
        curl2 = value_noise(h, w, 9, 9, 22, period)
        light = 0.55 + 0.75 * curl ** 1.6 + 0.35 * np.clip(curl2 - 0.62, 0, 1)
        light *= 1.06 - 0.25 * V
        arr = shade(np.tile(np.array([42., 33, 26]), (h, w, 1)), light)
        arr = mixc(arr, (96, 74, 54), np.clip(curl - 0.78, 0, 1) * 0.7)
    return arr


def paint_skin(char):
    region = 'skin'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    base = np.tile(np.array(SKIN_TONE[char], float) * 0.94, (h, w, 1))
    light = 0.94 + 0.10 * fbm(h, w, 31, period, 80)
    light *= 1 - 0.09 * np.exp(-((T - 0.845) / 0.018) ** 2) \
        * np.exp(-(phi / 0.9) ** 2)
    arr = shade(base, light)
    arr = mixc(arr, SKIN_SHADOW[char], 0.25 * (1 - np.cos(phi)) / 2)
    if char != 'parceira':
        return arr
    # colar delicado da referência, sobre o colo (frente do painel)
    im = to_img(arr)
    def necklace(d, dx):
        pts = []
        for a in np.linspace(-27, 27, 25):
            t = 0.842 - 0.050 * math.cos(math.radians(a) / 0.47) ** 2 \
                if abs(a) < 27 else 0.842
            p = px_of(char, region, a, max(t, 0.790))
            pts.append((p[0] + dx, p[1]))
        d.line(pts, fill=(176, 178, 184, 165), width=2)
        cx, cy = px_of(char, region, 0, 0.786)
        d.ellipse([cx + dx - 4, cy - 4, cx + dx + 4, cy + 5],
                  outline=(196, 198, 204, 220), width=2)
    return from_img(draw_wrap(im, region, necklace))


def paint_torso(char):
    region = 'torso'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    if char == 'cacador':
        mottle = fbm(h, w, 41, period, 110)
        grain = value_noise(h, w, 5, 5, 42, period)
        arr = mixc((36, 24, 16), (80, 56, 38), np.clip(mottle * 1.25 - 0.12, 0, 1))
        arr = shade(arr, 0.92 + 0.16 * grain)
        crease = np.clip(fbm(h, w, 43, period, 46) - 0.72, 0, 1)
        arr = shade(arr, 1 - 0.35 * crease)
        arr = shade(arr, 1 - 0.30 * np.exp(-(phi / 0.42) ** 2)
                    * np.clip((T - 0.58) / 0.2, 0, 1))
        arr = shade(arr, 1 - 0.28 * np.clip((T - 0.845) / 0.03, 0, 1))
        arr = shade(arr, 1 - 0.22 * np.clip((0.53 - T) / 0.03, 0, 1))
        cuff = (np.abs(phi) > 0.95) & (T < 0.565)
        arr = shade(arr, np.where(cuff, 0.82, 1.0))
        im = to_img(arr)
        stitch = (186, 148, 102, 125)
        def seams(d, dx):
            for ang in (180, -90, 90):
                p1 = px_of(char, region, ang, 0.87)
                p2 = px_of(char, region, ang, 0.50)
                stitch_line(d, [(p1[0] + dx, p1[1]), (p2[0] + dx, p2[1])], stitch)
            pts = [px_of(char, region, a, 0.775) for a in range(95, 266, 15)]
            stitch_line(d, [(p[0] + dx, p[1]) for p in pts], stitch)
            pts = [px_of(char, region, a, 0.528) for a in range(-180, 181, 15)]
            stitch_line(d, [(p[0] + dx, p[1]) for p in pts], stitch)
            for ang in (-27, 27):
                for t in (0.63, 0.705):
                    cx, cy = px_of(char, region, ang, t)
                    d.ellipse([cx + dx - 6, cy - 6, cx + dx + 6, cy + 6],
                              fill=(34, 26, 20, 255), outline=(150, 118, 84, 255))
        return from_img(draw_wrap(im, region, seams))
    # parceira: xadrez vermelho/laranja regular que dá a volta no corpo
    fu = (U * 24) % 1.0
    fv = ((0.87 - T) / 0.43 * 22) % 1.0
    def bands(f):
        col = np.zeros(f.shape + (3,))
        col[:] = (100, 24, 22)
        col = mixc(col, (164, 70, 26), np.clip(1 - np.abs(f - 0.30) / 0.17, 0, 1) ** 1.5)
        col = mixc(col, (206, 134, 42), np.clip(1 - np.abs(f - 0.30) / 0.045, 0, 1) * 0.7)
        col = mixc(col, (74, 20, 22), np.clip(1 - np.abs(f - 0.78) / 0.10, 0, 1) ** 1.5)
        col = mixc(col, (240, 200, 90), np.clip(1 - np.abs(f - 0.62) / 0.022, 0, 1) * 0.45)
        return col
    vert, horiz = bands(fu), bands(fv)
    arr = vert * 0.62 + horiz * 0.38 + vert * horiz / 255 * 0.35
    arr = shade(arr, 0.93 + 0.12 * value_noise(h, w, 4, 4, 52, period))
    cuff = (np.abs(phi) > 0.95) & (T > 0.615) & (T < 0.675)
    arr = shade(arr, np.where(cuff, 1.13, 1.0))
    arr = shade(arr, 1 - 0.20 * np.clip((0.485 - T) / 0.03, 0, 1))
    im = to_img(arr)
    def details(d, dx):
        for ang in (-31, 31):
            p1 = px_of(char, region, ang, 0.845)
            p2 = px_of(char, region, ang, 0.50)
            d.line([p1[0] + dx, p1[1], p2[0] + dx, p2[1]],
                   fill=(70, 22, 20, 200), width=4)
            for t in (0.80, 0.74, 0.68, 0.62, 0.56):
                cx, cy = px_of(char, region, ang, t)
                d.ellipse([cx + dx - 4, cy - 4, cx + dx + 4, cy + 4],
                          fill=(60, 34, 26, 255))
        cx, cy = px_of(char, region, 42, 0.755)
        d.rounded_rectangle([cx + dx - 34, cy - 30, cx + dx + 34, cy + 34],
                            6, outline=(84, 26, 24, 190), width=3)
        d.line([cx + dx - 34, cy - 8, cx + dx + 34, cy - 8],
               fill=(84, 26, 24, 190), width=3)
    return from_img(draw_wrap(im, region, details))


def paint_shirt(char):
    region = 'shirt'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    if char == 'cacador':
        arr = np.tile(np.array([27., 27, 31]), (h, w, 1))
        arr = shade(arr, 0.88 + 0.24 * fbm(h, w, 61, period, 90))
        arr = shade(arr, 1 - 0.35 * np.clip((T - 0.822) / 0.025, 0, 1)
                    * np.exp(-(phi / 0.8) ** 2))
        arr = shade(arr, 1 + 0.10 * np.exp(-(phi / 0.55) ** 2)
                    * np.exp(-((T - 0.72) / 0.09) ** 2))
        im = to_img(arr)
        def necklace(d, dx):
            pts = []
            for a in np.linspace(-24, 24, 25):
                t = 0.838 - 0.072 * math.cos(math.radians(a) / 0.42) ** 2 \
                    if abs(a) < 24 else 0.838
                p = px_of(char, region, a, max(t, 0.762))
                pts.append((p[0] + dx, p[1]))
            d.line(pts, fill=(168, 170, 176, 190), width=2)
            cx, cy = px_of(char, region, 0, 0.748)
            cx += dx
            d.ellipse([cx - 10, cy - 10, cx + 10, cy + 10],
                      outline=(196, 198, 204, 255), width=3)
            star = [(cx + 9 * math.sin(math.radians(a)),
                     cy - 9 * math.cos(math.radians(a)))
                    for a in (0, 144, 288, 72, 216, 0)]
            d.line(star, fill=(196, 198, 204, 255), width=3)
        return from_img(draw_wrap(im, region, necklace))
    arr = mixc((112, 70, 42), (146, 96, 58),
               np.exp(-(phi / 0.7) ** 2) * np.exp(-((T - 0.72) / 0.13) ** 2))
    arr = shade(arr, 0.94 + 0.10 * fbm(h, w, 63, period, 80))
    arr = shade(arr, 1 - 0.10 * np.exp(-((T - 0.685) / 0.012) ** 2)
                * np.exp(-(phi / 0.8) ** 2))
    arr = shade(arr, 1 - 0.08 * np.exp(-((T - 0.625) / 0.010) ** 2)
                * np.exp(-(phi / 0.8) ** 2))
    im = to_img(arr)
    def trim(d, dx):
        pts = []
        for a in np.linspace(-46, 46, 33):
            t = 0.778 + 0.85 * abs(math.sin(math.radians(a))) * 0.058
            p = px_of(char, region, a, t)
            pts.append((p[0] + dx, p[1]))
        d.line(pts, fill=(88, 54, 32, 255), width=9)
        d.line([(p[0], p[1] + 7) for p in pts], fill=(170, 122, 78, 200), width=2)
    return from_img(draw_wrap(im, region, trim))


def paint_strap(char):
    region = 'strap'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    arr = mixc((84, 58, 36), (122, 88, 56), fbm(h, w, 71, period, 70))
    # centro/largura iguais aos da curva desired_region(); fora da faixa
    # o overscan repinta com a roupa de baixo, então nada de escurecer aqui
    center = 0.695 + 0.165 * np.sin(phi)
    dist = np.abs(T - center)
    arr = shade(arr, 1 - 0.16 * np.exp(-((dist - 0.023) / 0.003) ** 2))
    im = to_img(arr)
    def details(d, dx):
        stitch = (196, 160, 108, 72)
        for off in (-0.016, 0.016):
            pts = []
            for a in range(-58, 59, 6):
                t = 0.695 + 0.165 * math.sin(math.radians(a)) + off
                p = px_of(char, region, a, t)
                pts.append((p[0] + dx, p[1]))
            stitch_line(d, pts, stitch, width=2, dash=6, gap=4)
        cx, cy = px_of(char, region, 30, 0.777)
        d.rounded_rectangle([cx + dx - 7, cy - 5, cx + dx + 7, cy + 5],
                            2, fill=(70, 48, 30, 255),
                            outline=(110, 114, 120, 255), width=2)
    return from_img(draw_wrap(im, region, details))


def paint_belt(char):
    region = 'belt'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    base = (74, 50, 32) if char == 'cacador' else (88, 56, 34)
    arr = mixc(tuple(v * 0.75 for v in base), base, fbm(h, w, 73, period, 60))
    im = to_img(arr)
    t_mid = 0.523 if char == 'cacador' else 0.585
    def details(d, dx):
        stitch = (200, 164, 112, 140)
        for t in (t_mid - 0.013, t_mid + 0.013):
            pts = [px_of(char, region, a, t) for a in range(-180, 181, 15)]
            stitch_line(d, [(p[0] + dx, p[1]) for p in pts], stitch, width=2)
        cx, cy = px_of(char, region, 0, t_mid)
        cx += dx
        if char == 'cacador':
            d.rounded_rectangle([cx - 16, cy - 13, cx + 16, cy + 13], 4,
                                fill=(52, 36, 24, 255),
                                outline=(146, 150, 156, 255), width=4)
            d.line([cx - 3, cy, cx + 14, cy], fill=(146, 150, 156, 255), width=3)
            for a in (-38, -52, -66):
                hx, hy = px_of(char, region, a, t_mid)
                d.ellipse([hx + dx - 4, hy - 4, hx + dx + 4, hy + 4],
                          fill=(30, 20, 12, 255))
        else:
            d.ellipse([cx - 42, cy - 34, cx + 42, cy + 34],
                      fill=(168, 172, 180, 255), outline=(96, 100, 108, 255), width=4)
            d.ellipse([cx - 32, cy - 25, cx + 32, cy + 25],
                      fill=(196, 200, 208, 255), outline=(120, 124, 132, 255), width=3)
            star = [(cx + 17 * math.sin(math.radians(a)),
                     cy - 17 * math.cos(math.radians(a)))
                    for a in (0, 144, 288, 72, 216, 0)]
            d.line(star, fill=(92, 96, 106, 255), width=4)
            d.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=(92, 96, 106, 255))
            for a in (-34, 34):
                lx, ly = px_of(char, region, a, t_mid)
                d.rectangle([lx + dx - 7, ly - 30, lx + dx + 7, ly + 30],
                            fill=(66, 42, 26, 255))
    return from_img(draw_wrap(im, region, details))


def paint_pouch(char):
    region = 'pouch'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    arr = mixc((86, 58, 36), (128, 90, 56), fbm(h, w, 75, period, 60))
    im = to_img(arr)
    def details(d, dx):
        stitch = (200, 164, 112, 140)
        for a in (-82, -50, 50, 82):
            cx, cy = px_of(char, region, a, 0.512)
            cx += dx
            d.line([cx - 40, cy - 26, cx + 40, cy - 26],
                   fill=(58, 38, 22, 255), width=4)
            stitch_line(d, [(cx - 40, cy - 18), (cx + 40, cy - 18)], stitch, width=2)
            d.ellipse([cx - 6, cy - 6, cx + 6, cy + 6],
                      fill=(190, 192, 198, 255), outline=(100, 102, 108, 255))
    return from_img(draw_wrap(im, region, details))


def paint_jeans(char):
    region = 'jeans'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    arr = mixc((28, 46, 72), (50, 72, 100), fbm(h, w, 81, period, 90))
    front = np.exp(-(phi / 0.62) ** 2)
    arr = mixc(arr, (84, 108, 138), front * 0.30
               * np.exp(-((T - (0.36 if char == 'cacador' else 0.52)) / 0.16) ** 2))
    arr = shade(arr, 0.95 + 0.09 * value_noise(h, w, 3, 3, 82, period))
    arr = mixc(arr, (64, 86, 114), 0.30 * (1 - np.cos(phi)) / 2)
    if char == 'cacador':
        arr = shade(arr, 1 - 0.18 * np.clip((0.115 - T) / 0.025, 0, 1))
    im = to_img(arr)
    stitch = (198, 146, 82, 225)
    def details(d, dx):
        if char == 'cacador':
            for ang in (90, -90):
                p1 = px_of(char, region, ang, 0.535)
                p2 = px_of(char, region, ang, 0.10)
                stitch_line(d, [(p1[0] + dx, p1[1]), (p2[0] + dx, p2[1])],
                            stitch, width=2)
            p1 = px_of(char, region, 0, 0.535)
            p2 = px_of(char, region, 0, 0.455)
            stitch_line(d, [(p1[0] + dx, p1[1]), (p2[0] + dx, p2[1])], stitch, width=2)
            for sgn in (-1, 1):
                pts = [px_of(char, region, sgn * a, 0.532 - 0.0016 * a)
                       for a in range(12, 72, 10)]
                stitch_line(d, [(p[0] + dx, p[1]) for p in pts], stitch, width=2)
            cx, cy = px_of(char, region, 180, 0.495)
            cx += dx
            d.rounded_rectangle([cx - 44, cy - 42, cx + 44, cy + 40], 8,
                                outline=stitch, width=3)
            d.line([cx - 44, cy - 24, cx + 44, cy - 24], fill=stitch, width=2)
        else:
            p1 = px_of(char, region, 0, 0.60)
            p2 = px_of(char, region, 0, 0.515)
            stitch_line(d, [(p1[0] + dx, p1[1]), (p2[0] + dx, p2[1])], stitch, width=2)
            for sgn in (-1, 1):
                pts = [px_of(char, region, sgn * a, 0.598 - 0.0011 * a)
                       for a in range(14, 76, 10)]
                stitch_line(d, [(p[0] + dx, p[1]) for p in pts], stitch, width=2)
                cx, cy = px_of(char, region, sgn * 142, 0.548)
                cx += dx
                d.rounded_rectangle([cx - 38, cy - 36, cx + 38, cy + 34], 8,
                                    outline=stitch, width=3)
    return from_img(draw_wrap(im, region, details))


def paint_boot(char):
    region = 'boot'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    period = w - 2 * PAD
    arr = mixc((58, 38, 24), (98, 66, 42), fbm(h, w, 91, period, 70))
    arr = shade(arr, 0.94 + 0.10 * value_noise(h, w, 4, 4, 92, period))
    arr = mixc(arr, (36, 26, 18), np.clip((0.020 - T) / 0.012, 0, 1))
    arr = mixc(arr, (140, 98, 62), np.exp(-(phi / 0.7) ** 2)
               * np.exp(-((T - 0.035) / 0.03) ** 2) * 0.5)
    im = to_img(arr)
    def details(d, dx):
        top = 0.125 if char == 'parceira' else 0.085
        cx, y_top = px_of(char, region, 0, top)
        cx += dx
        _, y_bot = px_of(char, region, 0, 0.028)
        d.rounded_rectangle([cx - 30, y_top, cx + 30, y_bot], 10,
                            fill=(58, 38, 24, 160))
        n = 6 if char == 'parceira' else 4
        for i in range(n):
            yy = y_top + (y_bot - y_top) * (i + 0.5) / n
            d.line([cx - 24, yy, cx + 24, yy], fill=(40, 26, 16, 255), width=7)
            d.line([cx - 24, yy - 3, cx + 24, yy - 3],
                   fill=(150, 108, 70, 200), width=2)
        if char == 'parceira':
            _, y1 = px_of(char, region, 0, 0.148)
            _, y2 = px_of(char, region, 0, 0.126)
            d.rectangle([dx, y1, dx + w, y2], fill=(62, 40, 24, 210))
            bx, by = px_of(char, region, 90, 0.137)
            d.rounded_rectangle([bx + dx - 14, by - 11, bx + dx + 14, by + 11],
                                3, outline=(186, 188, 194, 255), width=4)
    return from_img(draw_wrap(im, region, details))


def paint_wood(char):
    region = 'wood'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    Xp = (U - 0.5) * 0.46
    perp = (T - 1.45 * Xp)
    grain = 0.5 + 0.5 * np.sin(2 * math.pi * (26 * perp
                               + 0.6 * fbm(h, w, 95, None, 60)))
    arr = mixc((68, 40, 24), (120, 78, 46), 0.35 + 0.55 * grain ** 1.4)
    arr = shade(arr, 0.92 + 0.14 * fbm(h, w, 96, None, 80))
    arr = mixc(arr, (30, 28, 30), np.clip((T - 0.945) / 0.02, 0, 1)
               * np.clip((Xp - 0.08) / 0.04, 0, 1))
    return arr


def paint_steel(char):
    region = 'steel'
    x, y, w, h = PANELS[region]
    U, V, T, phi = panel_coords(char, region)
    Xp = (U - 0.5) * 0.46
    arr = mixc((28, 31, 36), (54, 59, 66), fbm(h, w, 97, None, 70))
    blade = np.clip((0.55 - T) / 0.06, 0, 1)
    arr = mixc(arr, (126, 136, 146), blade * 0.85)
    arr = shade(arr, 0.94 + 0.10 * value_noise(h, w, 3, 26, 98))
    arr = shade(arr, 1 + 0.18 * blade * np.exp(-((np.abs(Xp) - 0.068) / 0.006) ** 2))
    return arr


def paint_dark(char):
    region = 'dark'
    x, y, w, h = PANELS[region]
    arr = np.tile(np.array([26., 26, 30]), (h, w, 1))
    return shade(arr, 0.85 + 0.3 * fbm(h, w, 99, None, 70))


def paint_face(char):
    """Rosto desenhado grande no painel planar (supersample 3×).

    O painel inclui a franja/linha do cabelo no topo e mechas nas
    laterais, para a fronteira cabelo/rosto ficar limpa mesmo onde a
    classificação da malha é irregular. Traços medidos na malha:
    olhos T≈.905-.912, nariz T≈.887, boca T≈.866, queixo T≈.85."""
    SS = 3
    x0, y0, w, h = PANELS['face']
    cx, hw, tb, tt = FACE_BOX[char]
    W, H = w * SS, h * SS

    def P(X, T):
        u = 0.5 + (X - cx) / (2 * hw)
        v = (tt - T) / (tt - tb)
        return ((8 + u * (w - 16)) * SS, (8 + v * (h - 16)) * SS)

    def SX(dX):
        return dX / (2 * hw) * (w - 16) * SS

    def SY(dT):
        return dT / (tt - tb) * (h - 16) * SS

    yy, xx = np.mgrid[0:H, 0:W]
    Xg = cx + ((xx / SS - 8) / (w - 16) - 0.5) * 2 * hw
    Tg = tt - (yy / SS - 8) / (h - 16) * (tt - tb)
    tone = np.array(SKIN_TONE[char], float)
    light = 1.04 - 0.36 * np.clip((np.abs(Xg) - 0.024) / 0.034, 0, 1) ** 1.5
    light *= 0.96 + 0.08 * np.exp(-((Tg - 0.93) / 0.03) ** 2)
    light *= 1 - 0.16 * np.exp(-((Tg - 0.848) / 0.014) ** 2)
    arr = shade(np.tile(tone, (H, W, 1)), light)
    arr = shade(arr, 0.985 + 0.03 * fbm(H // 3, W // 3, 101, None, 60)
                .repeat(3, 0).repeat(3, 1)[:H, :W])
    im = to_img(arr)

    def overlay(fn, blur=0):
        nonlocal im
        layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        fn(ImageDraw.Draw(layer))
        if blur:
            layer = layer.filter(ImageFilter.GaussianBlur(blur * SS))
        im = Image.alpha_composite(im.convert('RGBA'), layer).convert('RGB')

    shadow = SKIN_SHADOW[char]

    def cheeks(d):
        for sgn in (-1, 1):
            px, py = P(sgn * 0.031, 0.884)
            col = (208, 130, 104, 40) if char == 'parceira' else (196, 128, 96, 32)
            d.ellipse([px - SX(0.018), py - SY(0.017),
                       px + SX(0.018), py + SY(0.017)], fill=col)
            px, py = P(sgn * 0.021, 0.897)
            d.ellipse([px - SX(0.013), py - SY(0.007),
                       px + SX(0.013), py + SY(0.007)],
                      fill=(255, 232, 210, 30))
    overlay(cheeks, blur=9)

    def nose(d):
        for sgn in (-1, 1):
            pts = [P(sgn * 0.0068, 0.910), P(sgn * 0.0092, 0.896),
                   P(sgn * 0.0118, 0.887)]
            d.line(pts, fill=shadow + (72,), width=int(2.6 * SS))
            px, py = P(sgn * 0.0074, 0.8832)
            d.ellipse([px - SX(0.0027), py - SY(0.0018),
                       px + SX(0.0027), py + SY(0.0018)],
                      fill=(96, 60, 44, 105))
        px, py = P(0, 0.891)
        d.ellipse([px - SX(0.005), py - SY(0.005), px + SX(0.005), py + SY(0.005)],
                  fill=(255, 236, 214, 34))
        px, py = P(0, 0.879)
        d.ellipse([px - SX(0.010), py - SY(0.003), px + SX(0.010), py + SY(0.003)],
                  fill=shadow + (58,))
    overlay(nose, blur=2.6)

    if char == 'parceira':
        # Rosto adulto/natural da referência nova: olho amendoado (largo e
        # baixo, pálpebra cobrindo o topo da íris), sobrancelha grossa e
        # quase reta perto do olho, lábio cheio, sardas leves. Nada de
        # olho redondo de boneca nem brilho grande.
        def eyes(d):
            for sgn in (-1, 1):
                ex, ey = P(sgn * 0.0238, 0.9052)
                ew, eh = SX(0.0108), SY(0.00385)
                # sombra da pálpebra / côncavo
                d.ellipse([ex - ew * 1.18, ey - eh * 2.5, ex + ew * 1.18,
                           ey + eh * 0.55], fill=(176, 122, 98, 58))
                # branco amendoado: topo mais reto, base rasa, cantos finos
                top = [(ex + a * ew, ey - eh * (1 - a * a) ** 0.62)
                       for a in np.linspace(-1, 1, 25)]
                bot = [(ex + a * ew, ey + eh * 0.78 * (1 - a * a) ** 0.85)
                       for a in np.linspace(1, -1, 25)]
                d.polygon(top + bot, fill=(244, 238, 230, 255))
                ir = eh * 1.02
                d.ellipse([ex - ir * 0.94, ey - ir * 1.04,
                           ex + ir * 0.94, ey + ir * 0.96],
                          fill=(96, 58, 34, 255))
                d.ellipse([ex - ir * 0.60, ey - ir * 0.66,
                           ex + ir * 0.60, ey + ir * 0.60],
                          fill=(54, 31, 18, 255))
                d.ellipse([ex - ir * 0.31, ey - ir * 0.34,
                           ex + ir * 0.31, ey + ir * 0.30],
                          fill=(16, 10, 8, 255))
                hx, hy = ex - ir * 0.34, ey - ir * 0.40
                d.ellipse([hx - ir * 0.15, hy - ir * 0.15,
                           hx + ir * 0.15, hy + ir * 0.15],
                          fill=(255, 255, 255, 215))
                # pálpebra superior cobre o topo da íris (olhar adulto)
                lid = [(ex + a * ew * 1.02,
                        ey - eh * (0.66 + 0.38 * (1 - a * a) ** 0.62))
                       for a in np.linspace(-1, 1, 25)]
                d.polygon(lid + [(ex + ew * 1.02, ey - eh * 2.6),
                                 (ex - ew * 1.02, ey - eh * 2.6)],
                          fill=(216, 162, 126, 255))
                # linha dos cílios seguindo a amêndoa, rabicho curto
                lash = [(ex + a * ew, ey - eh * (0.68 + 0.36 * (1 - a * a) ** 0.62))
                        for a in np.linspace(-1, 1, 25)]
                d.line(lash, fill=(36, 22, 15, 255), width=int(4.6 * SS))
                wing = (ex + sgn * ew * 1.22, ey - eh * 0.78)
                d.line([(ex + sgn * ew, ey - eh * 0.55), wing],
                       fill=(36, 22, 15, 240), width=int(2.8 * SS))
                lower = [(ex + a * ew * 0.92,
                          ey + eh * 0.80 * (1 - a * a) ** 0.85)
                         for a in np.linspace(-1, 1, 21)]
                d.line(lower, fill=(112, 72, 54, 135), width=int(1.7 * SS))
                # sobrancelha grossa, quase reta, cauda afinando
                bx, by = P(sgn * 0.0242, 0.9172)
                pts_top, pts_bot = [], []
                for a in np.linspace(0, 1, 21):
                    # a=0 canto interno, a=1 cauda
                    px = bx + sgn * (a - 0.46) * SX(0.0285)
                    py = by - math.sin(a * math.pi * 0.82) * SY(0.0026) \
                        + a * SY(0.0016)
                    thick = SY(0.00165) * (1 - 0.55 * a) * (0.75 + 0.45 * math.sin(a * math.pi))
                    pts_top.append((px, py - thick))
                    pts_bot.append((px, py + thick))
                d.polygon(pts_top + pts_bot[::-1], fill=(56, 36, 24, 242))
        overlay(eyes, blur=0.65)

        rng_f = np.random.default_rng(19)
        def freckles(d):
            for _ in range(150):
                Xf = rng_f.normal(0, 0.020)
                Tf = 0.889 + rng_f.normal(0, 0.006)
                if abs(Xf) > 0.040:
                    continue
                px, py = P(Xf, Tf)
                s = rng_f.uniform(0.7, 1.5) * SS
                d.ellipse([px - s, py - s, px + s, py + s],
                          fill=(150, 96, 70, 52))
        overlay(freckles, blur=0.7)

        def lips(d):
            mx, my = P(0, 0.8628)
            mw = SX(0.0178)
            # lábio superior com arco de cupido, inferior cheio
            upper = [(mx + a * mw,
                      my - SY(0.0056) * (1 - abs(a) ** 1.6)
                      - SY(0.0016) * math.exp(-((abs(a) - 0.34) / 0.20) ** 2))
                     for a in np.linspace(-1, 1, 25)]
            d.polygon(upper + [(mx + mw, my), (mx - mw, my)],
                      fill=(184, 103, 98, 255))
            lower = [(mx + a * mw * 0.94,
                      my + SY(0.0074) * (1 - a * a) ** 0.72)
                     for a in np.linspace(1, -1, 25)]
            d.polygon([(mx - mw * 0.94, my), (mx + mw * 0.94, my)] + lower,
                      fill=(203, 126, 116, 255))
            d.line([mx - mw, my, mx + mw, my], fill=(126, 62, 60, 255),
                   width=int(2.1 * SS))
            d.ellipse([mx - mw * 0.42, my + SY(0.0030),
                       mx + mw * 0.42, my + SY(0.0058)],
                      fill=(240, 176, 162, 105))
            px, py = P(0, 0.8495)
            d.ellipse([px - SX(0.010), py - SY(0.004),
                       px + SX(0.010), py + SY(0.004)],
                      fill=(255, 236, 214, 42))
        overlay(lips, blur=1.0)
    else:
        def brows(d):
            for sgn in (-1, 1):
                bx, by = P(sgn * 0.027, 0.9335)
                pts = [(bx + sgn * (a - 0.5) * SX(0.030),
                        by - math.sin(a * math.pi) * SY(0.0032))
                       for a in np.linspace(0, 1, 21)]
                d.line(pts, fill=(36, 26, 20, 240), width=int(4.6 * SS))
        overlay(brows, blur=0.8)

        def beard(d):
            pts = []
            for a in np.linspace(200, -20, 41):
                pts.append(P(0.042 * math.cos(math.radians(a)),
                             0.880 + 0.028 * math.sin(math.radians(a))))
            d.line(pts, fill=(44, 34, 26, 220), width=int(SY(0.016)))
            px, py = P(0, 0.852)
            d.ellipse([px - SX(0.026), py - SY(0.009), px + SX(0.026), py + SY(0.010)],
                      fill=(40, 30, 24, 205))
            for sgn in (-1, 1):
                px, py = P(sgn * 0.036, 0.878)
                d.ellipse([px - SX(0.011), py - SY(0.020),
                           px + SX(0.011), py + SY(0.020)],
                          fill=(40, 30, 24, 175))
            for sgn in (-1, 1):
                px, py = P(sgn * 0.0085, 0.8722)
                d.ellipse([px - SX(0.0095), py - SY(0.0026),
                           px + SX(0.0095), py + SY(0.0026)],
                          fill=(42, 32, 24, 150))
        overlay(beard, blur=2.4)

        rng = np.random.default_rng(7)
        def stubble(d):
            for _ in range(2600):
                a = rng.uniform(math.pi * 1.02, math.pi * 1.98)
                r = rng.uniform(0.80, 1.02)
                Xb = 0.042 * r * math.cos(a)
                Tb = 0.880 + 0.028 * r * math.sin(a)
                if Tb > 0.878 and abs(Xb) < 0.02:
                    continue
                px, py = P(Xb, Tb)
                s = rng.uniform(0.8, 1.8) * SS
                col = (24, 18, 14, 150) if rng.random() < 0.7 else (96, 74, 56, 130)
                d.ellipse([px - s, py - s, px + s, py + s], fill=col)
        overlay(stubble, blur=0.5)

        def mouth(d):
            mx, my = P(0, 0.8665)
            mw = SX(0.016)
            d.ellipse([mx - mw, my - SY(0.0032), mx + mw, my + SY(0.0012)],
                      fill=(150, 92, 80, 255))
            d.ellipse([mx - mw * 0.85, my, mx + mw * 0.85, my + SY(0.0042)],
                      fill=(168, 108, 94, 255))
            d.line([mx - mw, my, mx + mw, my], fill=(104, 60, 52, 255),
                   width=int(2.0 * SS))
        overlay(mouth, blur=1.0)

        def shades(d):
            for sgn in (-1, 1):
                x1, y1 = P(sgn * 0.0075, 0.9285)
                x2, y2 = P(sgn * 0.0515, 0.8985)
                box = [min(x1, x2), y1, max(x1, x2), y2]
                d.rounded_rectangle(box, radius=int(SY(0.009)),
                                    fill=(16, 16, 20, 255),
                                    outline=(8, 8, 10, 255), width=int(3 * SS))
                for k, alpha in ((0, 120), (1, 60)):
                    off = k * SX(0.009)
                    pts = [(box[0] + SX(0.006) + off, box[3] - SY(0.003)),
                           (box[0] + SX(0.020) + off, box[1] + SY(0.004))]
                    d.line(pts, fill=(210, 224, 238, alpha), width=int(3.4 * SS))
                hx1, hy1 = P(sgn * 0.0515, 0.921)
                hx2, hy2 = P(sgn * 0.062, 0.919)
                d.line([hx1, hy1, hx2, hy2], fill=(12, 12, 14, 255),
                       width=int(3.2 * SS))
            bx1, by = P(-0.009, 0.9235)
            bx2, _ = P(0.009, 0.9235)
            d.line([bx1, by, bx2, by], fill=(10, 10, 12, 255), width=int(3.6 * SS))
        overlay(shades, blur=0.6)

    arr = from_img(im)
    if char == 'parceira':
        # franja em mechas separadas (pontas irregulares, testa aparecendo
        # entre elas), laterais fechando o rosto oval da referência
        fringe = 0.9305 - 0.30 * np.maximum(0, np.abs(Xg) - 0.034) \
            + 0.0014 * np.sin(Xg * 430) + 0.0011 * np.sin(Xg * 173 + 1.3) \
            + 0.0006 * np.sin(Xg * 761 + 0.4)
        side = np.abs(Xg) > 0.0418 - 0.009 * np.clip((0.90 - Tg) / 0.07, 0, 1)
        hair_mask = (Tg >= fringe) | (side & (Tg > 0.845))
        strands = 0.5 + 0.5 * np.sin(2 * math.pi * (Xg / 0.0035
                                     + 0.35 * np.sin(Tg * 90)))
        hair_col = shade(np.tile(np.array([58., 38, 27]), (H, W, 1)),
                         0.74 + 0.34 * strands ** 1.6)
        hair_col = mixc(hair_col, (124, 84, 56),
                        np.clip(strands - 0.88, 0, 1) * 0.55)
    else:
        hairline = 0.939 - 0.50 * np.maximum(0, np.abs(Xg) - 0.028) \
            + 0.002 * np.sin(Xg * 260)
        side = (np.abs(Xg) > 0.049) & (Tg > 0.905)
        hair_mask = (Tg >= hairline) | side
        curl = fbm(H // 3, W // 3, 23, None, 22).repeat(3, 0).repeat(3, 1)[:H, :W]
        hair_col = shade(np.tile(np.array([40., 31, 24]), (H, W, 1)),
                         0.55 + 0.85 * curl ** 1.6)
    soft = np.asarray(Image.fromarray((hair_mask * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(1.6 * SS)), float) / 255
    arr = mixc(arr, hair_col, np.clip(soft, 0, 1))
    im = to_img(arr)

    def corners(d):
        if char == 'cacador':
            # gola nas laterais, pescoço de pele no centro — nada de
            # mancha escura subindo até a barba
            for sgn in (-1, 1):
                pts = [P(sgn * 0.062, 0.872), P(sgn * 0.062, 0.838),
                       P(sgn * 0.034, 0.838), P(sgn * 0.044, 0.862)]
                d.polygon(pts, fill=(74, 52, 38, 255))
            # base do painel = pescoço (faces do rosto que descem até a
            # gola amostram esta faixa; camiseta vem do overscan)
            pts = [P(-0.027, 0.838), P(0.027, 0.838), P(0.024, 0.856),
                   P(-0.024, 0.856)]
            d.polygon(pts, fill=(178, 128, 96, 255))
        else:
            for sgn in (-1, 1):
                pts = [P(sgn * 0.060, 0.858), P(sgn * 0.060, 0.826),
                       P(sgn * 0.034, 0.826), P(sgn * 0.046, 0.848)]
                d.polygon(pts, fill=(150, 52, 34, 255))
    overlay(corners, blur=1.2)
    return from_img(im.resize((w, h), Image.LANCZOS))


PAINTERS = {'face': paint_face, 'hair': paint_hair, 'skin': paint_skin,
            'torso': paint_torso, 'shirt': paint_shirt, 'strap': paint_strap,
            'belt': paint_belt, 'pouch': paint_pouch, 'jeans': paint_jeans,
            'boot': paint_boot, 'wood': paint_wood, 'steel': paint_steel,
            'dark': paint_dark}


def _sample_panel(arr, char, region, phi_deg, T):
    """Amostra bilinear do painel `region` em (phi, T) do corpo.

    Todos os painéis cilíndricos compartilham phi/T, então a cor da
    região vizinha no mesmo ponto do corpo é só amostrar o painel dela
    (xadrez, fivela, costuras e colar vêm junto, alinhados)."""
    x, y, w, h = PANELS[region]
    if region in ('jeans', 'boot') and char == 'cacador':
        u = (np.radians(phi_deg) + math.pi / 2) / (2 * math.pi)
    else:
        u = 0.5 + np.radians(phi_deg) / (2 * math.pi)
    tb, tt = T_RANGES[char][region]
    v = np.clip((tt - T) / (tt - tb), 0, 1)
    period = w - 2 * PAD
    px = PAD + np.mod(u * period, period)
    py = np.clip(8 + v * (h - 16), 0, h - 1.001)
    x0 = np.floor(px).astype(int)
    y0 = np.floor(py).astype(int)
    fx, fy = (px - x0)[..., None], (py - y0)[..., None]
    x1 = PAD + np.mod(x0 - PAD + 1, period)
    top = arr[y0, x0] * (1 - fx) + arr[y0, x1] * fx
    bot = arr[y0 + 1, x0] * (1 - fx) + arr[y0 + 1, x1] * fx
    return top * (1 - fy) + bot * fy


def _overscan_zone(char, region, aphi, T):
    """Onde o painel pode ser repintado pela região vizinha sem atingir
    outra parte do corpo que amostra o mesmo (phi, T) — mãos, braços,
    cabelo e arma ficam de fora."""
    front = aphi < 84
    back = aphi > 128
    if char == 'parceira':
        zones = {
            'torso': ((front | back) & (T > 0.44) & (T < 0.87)
                      | ((aphi >= 80) & (aphi <= 122)
                         & (T > 0.585) & (T < 0.70))),
            'shirt': front & (T > 0.50) & (T < 0.87),
            'skin': ((front & (T > 0.56) & (T < 0.845))
                     | ((aphi >= 80) & (aphi <= 122)
                        & (T > 0.585) & (T < 0.70))),
            'jeans': (front | back) & (T > 0.46),
            'belt': front & (T > 0.52) & (T < 0.65),
        }
    else:
        zones = {
            'torso': (front | back) & (T > 0.44) & (T < 0.88),
            'shirt': front & (T > 0.48) & (T < 0.88),
            'strap': front & (T > 0.48) & (T < 0.88),
            'skin': (aphi < 60) & (T > 0.79) & (T < 0.865),
            'belt': front & (T > 0.46) & (T < 0.60),
            'pouch': front & (T > 0.44) & (T < 0.60),
        }
    return zones.get(region)


def paint_atlas(char):
    panels = {region: PAINTERS[region](char) for region in PANELS}
    source = dict(panels)  # amostrar sempre o painel original
    # Overscan: dentro da zona, cada painel é repintado com a cor da
    # região que desired_region() manda naquele (phi, T), com feather
    # de poucos px na curva. Dente de classificação que cruza a fronteira
    # amostra a cor do outro lado e some; a borda visível é a curva
    # suave, sem banda nem remendo (a cor é função da posição).
    for region in list(panels):
        if region not in T_RANGES[char]:
            continue
        U, V, T, phi = panel_coords(char, region)
        phi_deg = (np.degrees(phi) + 180) % 360 - 180
        zone = _overscan_zone(char, region, np.abs(phi_deg), T)
        if zone is None:
            continue
        want = desired_region(char, phi_deg, T)
        alpha = ((want != region) & zone).astype(float)
        if not alpha.any():
            continue
        alpha = np.asarray(
            Image.fromarray((alpha * 255).astype(np.uint8))
            .filter(ImageFilter.GaussianBlur(2.2)), float) / 255
        arr = panels[region]
        for other in sorted(set(want[zone]) - {region}):
            sel = want == other
            if not sel.any():
                continue
            sampled = _sample_panel(source[other], char, other, phi_deg, T)
            a = np.where(sel, alpha, 0)[..., None]
            arr = arr * (1 - a) + sampled * a
        panels[region] = arr
    atlas = np.tile(np.array([44., 32, 24]), (ATLAS, ATLAS, 1))
    for region, (x, y, w, h) in PANELS.items():
        atlas[y:y + h, x:x + w] = panels[region]
    return atlas

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'debug'
    base = sys.argv[2] if len(sys.argv) > 2 else '/tmp/skins'
    out = sys.argv[3] if len(sys.argv) > 3 else base
    if cmd == 'debug':
        debug(base, out)
    elif cmd == 'build':
        build(base, out)
    elif cmd == 'render':
        render_final(base, out)
    else:
        raise SystemExit(f'comando desconhecido: {cmd}')

#!/usr/bin/env python3
"""Correções de textura/material dos 3 modelos reais, sem regenerar.

Diagnóstico (renders frente/costas/lado dos GLBs otimizados, 2026-12-12):
- Parceira: cabelo com riscos horizontais — a cor foi projetada
  ortograficamente (colorir_parceira.py: u=x, v=y), então as laterais
  do cabelo amostram uma linha vertical da referência e viram bandas.
  Correção: faces de cabelo ganham UV cilíndrico (ângulo em volta do
  corpo × altura) apontando para um retalho de fios verticais pintado
  ao lado da textura; franja/rosto/xadrez intactos. Pernas não são
  tocadas (o jogo já as refaz em legs.ts/rebuildLegs).
- Caçador: jaqueta cinza desbotada (referência: couro preto/marrom) e
  material com metalness ~0,34–0,46 do mapa RM lavando a cor.
  Correção: footprint UV das faces da jaqueta repintado para couro
  marrom-escuro preservando os vincos; adaga/faca escurecidas para
  aço; metallicFactor 0, roughness 0,68, mapa RM removido.
- Lobisomem: facetado/brilhante — simplify 0,18 (52 mil tris) e mapa
  RM com roughness ~0,06 (quase espelho). Correção: reotimizar do
  bruto de braço corrigido com simplify-ratio 0,30/erro 0,001
  (~87 mil tris, <800 KB), normais suavizadas por posição, tanga/
  cinto vermelho-vivo -> couro marrom, peito claro com blur seletivo
  anti-faceta pintada, metallic 0 / roughness 0,92 / normal 0,7,
  mapa RM removido. O estilo low-poly facetado é da própria
  referência; isto só tira o excesso do simplify + brilho.

Uso (gltf-transform do cache do npx; GT pode apontar o binário):
  GT=~/.npm/_npx/<hash>/node_modules/.bin/gltf-transform
  $GT copy modelos-3d/cacador-otimizado.glb /tmp/cacador-dec.glb
  $GT copy modelos-3d/parceira-otimizada.glb /tmp/parceira-dec.glb
  $GT optimize modelos-3d/lobisomem-braco-corrigido.glb /tmp/lobo.glb \
      --compress meshopt --simplify true --simplify-ratio 0.30 \
      --simplify-error 0.001 --join false --flatten false \
      --palette false --instance false --texture-compress webp \
      --texture-size 1024
  $GT copy /tmp/lobo.glb /tmp/lobisomem-dec.glb
  python3 modelos-3d/corrigir_texturas.py /tmp   # gera *-edit.glb
  for n in cacador parceira lobisomem; do
    $GT optimize /tmp/$n-edit.glb modelos-3d/$n-otimizado.glb \
      --compress meshopt --simplify false --join false --flatten false \
      --palette false --instance false --weld false \
      --texture-compress webp --texture-size 2048
  done
  (parceira: saída parceira-otimizada.glb)
Depois re-embed base64 em src/game/scene/glb/data/*.ts.
"""
import io
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16,
      5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


class Glb:
    def __init__(self, path):
        d = open(path, 'rb').read()
        ln = struct.unpack('<I', d[12:16])[0]
        self.j = json.loads(d[20:20 + ln])
        off = 20 + ln
        bln = struct.unpack('<I', d[off:off + 4])[0]
        self.buf = bytearray(d[off + 8:off + 8 + bln])

    def accessor(self, i):
        a = self.j['accessors'][i]
        bv = self.j['bufferViews'][a['bufferView']]
        dt, n = CT[a['componentType']], NC[a['type']]
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride')
        if stride and stride != np.dtype(dt).itemsize * n:
            raw = np.frombuffer(bytes(self.buf), dtype=np.uint8, offset=start,
                                count=stride * (a['count'] - 1) + np.dtype(dt).itemsize * n)
            arr = np.lib.stride_tricks.as_strided(
                raw, shape=(a['count'], n * np.dtype(dt).itemsize),
                strides=(stride, 1)).copy().view(dt).reshape(a['count'], n)
        else:
            arr = np.frombuffer(bytes(self.buf), dtype=dt,
                                count=a['count'] * n, offset=start).reshape(-1, n).copy()
        if a.get('normalized'):
            arr = np.maximum(arr.astype(float) / np.iinfo(dt).max, -1.0)
        return arr

    def _append(self, data):
        while len(self.buf) % 4:
            self.buf.append(0)
        off = len(self.buf)
        self.buf += data
        self.j['bufferViews'].append(
            {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)})
        return len(self.j['bufferViews']) - 1

    def set_accessor(self, i, arr, component_type, type_):
        arr = np.ascontiguousarray(arr)
        bv = self._append(arr.tobytes())
        a = self.j['accessors'][i]
        a.update({'bufferView': bv, 'byteOffset': 0, 'componentType': component_type,
                  'type': type_, 'count': len(arr)})
        a.pop('normalized', None)
        if type_ == 'VEC3' and component_type == 5126:
            a['min'] = arr.min(0).tolist()
            a['max'] = arr.max(0).tolist()
        else:
            a.pop('min', None); a.pop('max', None)

    def image(self, i):
        bv = self.j['bufferViews'][self.j['images'][i]['bufferView']]
        raw = bytes(self.buf[bv.get('byteOffset', 0):
                             bv.get('byteOffset', 0) + bv['byteLength']])
        return np.asarray(Image.open(io.BytesIO(raw)).convert('RGB'), float)

    def set_image(self, i, arr):
        out = io.BytesIO()
        Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(out, 'PNG')
        self.j['images'][i]['bufferView'] = self._append(out.getvalue())
        self.j['images'][i]['mimeType'] = 'image/png'

    def parts(self):
        """(prim, pos_mundo, normais, uv, indices) por primitiva."""
        out = []

        def mat(node):
            m = np.eye(4)
            if 'matrix' in node:
                return np.array(node['matrix']).reshape(4, 4).T
            t = node.get('translation', [0, 0, 0])
            x, y, z, w = node.get('rotation', [0, 0, 0, 1])
            s = node.get('scale', [1, 1, 1])
            R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
            m[:3, :3] = R @ np.diag(s); m[:3, 3] = t
            return m

        def walk(ni, parent):
            node = self.j['nodes'][ni]
            m = parent @ mat(node)
            if 'mesh' in node:
                for p in self.j['meshes'][node['mesh']]['primitives']:
                    v = self.accessor(p['attributes']['POSITION']).astype(float)
                    v = (m[:3, :3] @ v.T).T + m[:3, 3]
                    n = self.accessor(p['attributes']['NORMAL']).astype(float)
                    uv = self.accessor(p['attributes']['TEXCOORD_0']).astype(float)
                    f = self.accessor(p['indices']).reshape(-1, 3).astype(int)
                    out.append((p, v, n, uv, f))
            for c in node.get('children', []):
                walk(c, m)

        for ni in self.j['scenes'][self.j.get('scene', 0)]['nodes']:
            walk(ni, np.eye(4))
        return out

    def save(self, path):
        self.j['buffers'][0]['byteLength'] = len(self.buf)
        js = json.dumps(self.j).encode()
        js += b' ' * (-len(js) % 4)
        buf = bytes(self.buf) + b'\0' * (-len(self.buf) % 4)
        total = 12 + 8 + len(js) + 8 + len(buf)
        with open(path, 'wb') as fh:
            fh.write(struct.pack('<III', 0x46546C67, 2, total))
            fh.write(struct.pack('<II', len(js), 0x4E4F534A)); fh.write(js)
            fh.write(struct.pack('<II', len(buf), 0x004E4942)); fh.write(buf)


def sample(tex, uv):
    tx = np.clip((uv[:, 0] % 1) * (tex.shape[1] - 1), 0, tex.shape[1] - 1).astype(int)
    ty = np.clip((uv[:, 1] % 1) * (tex.shape[0] - 1), 0, tex.shape[0] - 1).astype(int)
    return tex[ty, tx]


def uv_footprint(uv, faces, shape, dilate=2):
    """Máscara de texels cobertos pelos triângulos (rasterização em UV)."""
    H, W = shape[:2]
    mask = np.zeros((H, W), bool)
    pts = np.stack([uv[:, 0] * (W - 1), uv[:, 1] * (H - 1)], 1)
    for tri in faces:
        x, y = pts[tri, 0], pts[tri, 1]
        x0, x1 = int(max(0, x.min() - dilate)), int(min(W - 1, x.max() + dilate))
        y0, y1 = int(max(0, y.min() - dilate)), int(min(H - 1, y.max() + dilate))
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        den = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if abs(den) < 1e-9:
            continue
        w0 = ((y[1] - y[2]) * (xs - x[2]) + (x[2] - x[1]) * (ys - y[2])) / den
        w1 = ((y[2] - y[0]) * (xs - x[2]) + (x[0] - x[2]) * (ys - y[2])) / den
        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w0 + w1 <= 1.02)
        # dilatação barata: borra a caixa local via máximo deslocado
        sub = mask[y0:y1 + 1, x0:x1 + 1]
        sub |= inside
        for dy in range(-dilate, dilate + 1):
            for dx in range(-dilate, dilate + 1):
                if dx or dy:
                    shifted = np.roll(np.roll(inside, dy, 0), dx, 1)
                    if dy > 0: shifted[:dy] = False
                    if dy < 0: shifted[dy:] = False
                    if dx > 0: shifted[:, :dx] = False
                    if dx < 0: shifted[:, dx:] = False
                    sub |= shifted
    return mask


def blur(arr, radius):
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(radius)), float)


# ---------------------------------------------------------------- caçador
def cacador(src, dst):
    g = Glb(src)
    prim, v, _n, uv, f = g.parts()[0]
    tex = g.image(0)
    mn, mx = v.min(0), v.max(0)
    t = (v[:, 1] - mn[1]) / (mx[1] - mn[1])
    c = sample(tex, uv)
    lum, sat = c.mean(1), c.max(1) - c.min(1)
    jacket_v = (t > 0.47) & (t < 0.885) & (sat < 42) & (lum > 10) & (lum < 200)
    # lâminas: claras, na cintura, à frente (adaga + faca do outro lado)
    blade_v = (t > 0.38) & (t < 0.53) & (np.abs(v[:, 0]) > 0.055) & (v[:, 2] > 0.03) \
        & (sat < 30) & (lum > 68)
    jacket_v &= ~blade_v
    jacket_f = jacket_v[f].sum(1) >= 2
    blade_f = blade_v[f].sum(1) >= 2
    other_f = ~jacket_f & ~blade_f
    jm = uv_footprint(uv, f[jacket_f], tex.shape, dilate=2)
    bm = uv_footprint(uv, f[blade_f], tex.shape, dilate=1)
    om = uv_footprint(uv, f[other_f], tex.shape, dilate=0)
    print(f'caçador: faces jaqueta {jacket_f.sum()}, lâmina {blade_f.sum()}, '
          f'texels jaqueta {jm.sum()}, sobreposição c/ resto {(jm & om).sum()} '
          f'({100 * (jm & om).sum() / max(jm.sum(), 1):.1f}%)')
    # footprint dilatado, mas só texels cinzentos: ilhas compartilhadas
    # coloridas (jeans, pele) ficam protegidas pela cor, não pela máscara
    grey = (tex.max(2) - tex.min(2) < 38) & (tex.mean(2) > 18) & (tex.mean(2) < 205)
    jm &= grey
    L = tex.mean(2)
    base = 15 + 132 * np.clip(L / 255, 0, 1) ** 1.3
    leather = np.stack([base * 1.09, base * 0.93, base * 0.78], 2)
    tex[jm] = 0.85 * leather[jm] + 0.15 * (tex[jm] * 0.55)
    bm &= grey & (tex.mean(2) > 55)
    tex[bm] *= np.array([0.50, 0.54, 0.62])  # aço escuro azulado
    g.set_image(0, tex)
    pbr = g.j['materials'][0]['pbrMetallicRoughness']
    pbr.pop('metallicRoughnessTexture', None)
    pbr['metallicFactor'] = 0.0
    pbr['roughnessFactor'] = 0.68
    g.save(dst)


# ---------------------------------------------------------------- parceira
def hair_patch(w, h, seed=7):
    """Retalho de fios verticais: cor varia com u (ângulo), quase nada com v."""
    rng = np.random.default_rng(seed)
    u = np.linspace(0, 1, w)[None, :].repeat(h, 0)
    vv = np.linspace(0, 1, h)[:, None].repeat(w, 1)
    wavy = u + 0.010 * np.sin(2 * np.pi * (2.0 * vv + 5 * u)) \
        + 0.006 * np.sin(2 * np.pi * (3.7 * vv - 9 * u))
    strands = (0.5 + 0.5 * np.sin(2 * np.pi * (34 * wavy
                                   + 0.35 * np.sin(2 * np.pi * 3 * u + vv * 2.2))))
    strands = 0.62 + 0.38 * strands ** 1.6
    fine = 0.5 + 0.5 * np.sin(2 * np.pi * (113 * wavy + 0.6 * vv))
    # ruído por coluna (fio), suavizado na vertical: sem bandas horizontais
    col_noise = rng.normal(0, 1, w)
    col_noise = np.convolve(np.pad(col_noise, 2, mode='wrap'), np.ones(5) / 5, 'valid')
    light = strands * (0.90 + 0.10 * fine) * (1 + 0.06 * col_noise[None, :])
    light *= 1.12 - 0.38 * vv  # pontas mais escuras
    base = np.array([60., 39., 27.])  # castanho quente da referência
    return base[None, None, :] * light[:, :, None]


def parceira(src, dst):
    g = Glb(src)
    for pi, (prim, v, n, uv, f) in enumerate(g.parts()):
        tex = g.image(pi)
        H, W = tex.shape[:2]
        mn, mx = v.min(0), v.max(0)
        t = (v[:, 1] - mn[1]) / (mx[1] - mn[1])
        xn = v[:, 0] / (mx[0] - mn[0])
        zn = v[:, 2] / (mx[2] - mn[2])
        c = sample(tex, uv)
        lum, sat = c.mean(1), c.max(1) - c.min(1)
        dark = (lum < 115) & (c[:, 0] >= c[:, 1] - 5) & (sat < 60)
        hair_v = ((t > 0.815) & dark) \
            | ((t > 0.665) & (t <= 0.90) & (zn < -0.02) & (np.abs(xn) < 0.24) & dark) \
            | ((t > 0.63) & (t <= 0.90) & (zn > 0.02) & (np.abs(xn) > 0.13)
               & (np.abs(xn) < 0.31) & dark)
        hair_v &= ~((t > 0.845) & (t < 0.935) & (np.abs(xn) < 0.15) & (zn > 0.10))  # rosto; franja acima entra
        hair_f = hair_v[f].sum(1) >= 2
        # textura nova: original + retalho de cabelo à direita
        patch_w = 160
        canvas = np.zeros((H, W + patch_w, 3))
        # suaviza bandas nos texels escuros do topo (franja/restos)
        canvas[:, :W] = tex  # original intacta: franja/rosto/xadrez
        canvas[:, W:] = hair_patch(patch_w, H, seed=7 + pi)
        g.set_image(pi, canvas)
        # UV: original encolhe p/ caber; cabelo vai p/ o retalho (cilíndrico)
        uv2 = uv.copy()
        uv2[:, 0] *= W / (W + patch_w)
        angle = np.arctan2(v[:, 2] / 0.75, v[:, 0])
        u_hair = (W + 6 + ((angle + np.pi) / (2 * np.pi)) * (patch_w - 12)) / (W + patch_w)
        v_hair = np.clip(1.04 - t * 0.98, 0.02, 0.98)
        # divide vértices: faces de cabelo usam cópias com UV novo
        pos_local = g.accessor(prim['attributes']['POSITION']).astype(float)
        nrm_local = g.accessor(prim['attributes']['NORMAL']).astype(float)
        used = np.unique(f[hair_f])
        remap = {int(old): len(v) + i for i, old in enumerate(used)}
        pos2 = np.vstack([pos_local, pos_local[used]])
        nrm2 = np.vstack([nrm_local, nrm_local[used]])
        uv_all = np.vstack([uv2, np.stack([u_hair[used], v_hair[used]], 1)])
        f2 = f.copy()
        for tri in np.where(hair_f)[0]:
            f2[tri] = [remap[int(i)] for i in f[tri]]
        g.set_accessor(prim['attributes']['POSITION'], pos2.astype(np.float32), 5126, 'VEC3')
        g.set_accessor(prim['attributes']['NORMAL'], nrm2.astype(np.float32), 5126, 'VEC3')
        g.set_accessor(prim['attributes']['TEXCOORD_0'], uv_all.astype(np.float32), 5126, 'VEC2')
        g.set_accessor(prim['indices'], f2.reshape(-1).astype(np.uint32), 5125, 'SCALAR')
        print(f'parceira prim{pi}: faces cabelo {hair_f.sum()}/{len(f)}, '
              f'+{len(used)} vértices, textura {W}x{H} -> {W + patch_w}x{H}')
    for m in g.j['materials']:
        m['pbrMetallicRoughness']['roughnessFactor'] = 0.80
        m['pbrMetallicRoughness']['metallicFactor'] = 0.0
    g.save(dst)


# ---------------------------------------------------------------- lobisomem
def lobisomem(src, dst):
    g = Glb(src)
    prim, v, n, uv, f = g.parts()[0]
    tex = g.image(0)
    t = (v[:, 1] - v[:, 1].min()) / (v[:, 1].max() - v[:, 1].min())
    c = sample(tex, uv)
    # tanga/cinto: região da cintura + cor avermelhada (olhos ficam fora)
    cloth_v = (t > 0.30) & (t < 0.54) & (c[:, 0] > 55) & (c[:, 0] > c[:, 1] * 1.12)
    cloth_f = cloth_v[f].sum(1) >= 2
    cm = uv_footprint(uv, f[cloth_f], tex.shape, dilate=3)
    om = uv_footprint(uv, f[~cloth_f], tex.shape, dilate=0)
    cm &= ~om | uv_footprint(uv, f[cloth_f], tex.shape, dilate=1)
    # couro marrom pela luminância: some o vermelho-vivo e o roxo da sombra
    lum_c = tex[cm].mean(1, keepdims=True)
    leather = np.clip(lum_c * np.array([1.18, 0.80, 0.58]), 0, 255)
    tex[cm] = 0.78 * leather + 0.22 * tex[cm]
    # peito claro: blur seletivo p/ desfazer faceta pintada
    light = (tex[:, :, 0] > 145) & (tex[:, :, 1] > 125) & (tex[:, :, 2] > 105)
    blurred = blur(tex, 2.2)
    tex[light] = 0.45 * tex[light] + 0.55 * blurred[light]
    # pelagem azul-arroxeada -> cinza (referência é cinza)
    blue = (tex[:, :, 2] > tex[:, :, 0] + 8) & (tex.mean(2) < 170)
    tex[blue, 2] = tex[blue, 0] + (tex[blue, 2] - tex[blue, 0]) * 0.45
    g.set_image(0, tex)
    print(f'lobisomem: faces tanga/cinto {cloth_f.sum()}, texels {cm.sum()}, '
          f'peito claro {light.sum()} texels')
    # normais suavizadas por posição (costuras de UV incluídas)
    pos_local = g.accessor(prim['attributes']['POSITION']).astype(float)
    nrm_local = g.accessor(prim['attributes']['NORMAL']).astype(float)
    fn = np.cross(pos_local[f[:, 1]] - pos_local[f[:, 0]],
                  pos_local[f[:, 2]] - pos_local[f[:, 0]])
    key = np.round(pos_local, 5)
    _u, inv = np.unique(key, axis=0, return_inverse=True)
    acc = np.zeros((inv.max() + 1, 3))
    for k in range(3):
        np.add.at(acc, inv[f[:, k]], fn)
    smooth = acc[inv]
    smooth /= np.maximum(np.linalg.norm(smooth, axis=1, keepdims=True), 1e-12)
    # normal local pode estar em espaço quantizado: usa direção do mundo
    # (nó só escala uniforme, então local == mundo a menos de sinal)
    if np.einsum('ij,ij->i', smooth, nrm_local).mean() < 0:
        smooth = -smooth
    nrm2 = 0.65 * smooth + 0.35 * nrm_local
    nrm2 /= np.maximum(np.linalg.norm(nrm2, axis=1, keepdims=True), 1e-12)
    g.set_accessor(prim['attributes']['POSITION'], pos_local.astype(np.float32), 5126, 'VEC3')
    g.set_accessor(prim['attributes']['NORMAL'], nrm2.astype(np.float32), 5126, 'VEC3')
    g.set_accessor(prim['attributes']['TEXCOORD_0'], uv.astype(np.float32), 5126, 'VEC2')
    g.set_accessor(prim['indices'], f.reshape(-1).astype(np.uint32), 5125, 'SCALAR')
    mat = g.j['materials'][0]
    pbr = mat['pbrMetallicRoughness']
    pbr.pop('metallicRoughnessTexture', None)
    pbr['metallicFactor'] = 0.0
    pbr['roughnessFactor'] = 0.92
    if 'normalTexture' in mat:
        mat['normalTexture']['scale'] = 0.7
    g.save(dst)


if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
    cacador(f'{base}/cacador-dec.glb', f'{base}/cacador-edit.glb')
    parceira(f'{base}/parceira-dec.glb', f'{base}/parceira-edit.glb')
    lobisomem(f'{base}/lobisomem-dec.glb', f'{base}/lobisomem-edit.glb')
    print('ok')

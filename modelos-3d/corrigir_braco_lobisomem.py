#!/usr/bin/env python3
"""Corrige o braço cotoco do lobisomem do Tripo.

O braço esquerdo (x<0) termina no antebraço (~y .45 da altura), sem
mão/garra; o direito (x>0) vai até ~y .35 com garra completa.
Correção: remove o braço defeituoso inteiro, ombro incluído (centroide
x<-.12 e .40<y<.74; ponta do cotoco x<-.145 abaixo de y .40, sem cortar
coxa/tanga) e duplica espelhados os triângulos do braço bom (centroide
x>.12 e .28<y<.74), com UV/normais espelhadas — textura e forma
idênticas às do braço bom. Corte menor (v7: x .135/y .62) deixava
resíduo do cotoco e o ombro original mais grosso, e o braço reconstruído
ficava desproporcional na prévia.

Uso: python3 modelos-3d/corrigir_braco_lobisomem.py [entrada] [saida]
"""
import json, struct, sys
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else 'modelos-3d/lobisomem-bruto.glb'
DST = sys.argv[2] if len(sys.argv) > 2 else 'modelos-3d/lobisomem-braco-corrigido.glb'
X_CUT, Y_CUT = 0.12, 0.74

d = open(SRC, 'rb').read()
ln = struct.unpack('<I', d[12:16])[0]
j = json.loads(d[20:20+ln]); off = 20 + ln
bln = struct.unpack('<I', d[off:off+4])[0]
buf = d[off+8:off+8+bln]

def acc_bytes(i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    return buf[bv.get('byteOffset', 0)+a.get('byteOffset', 0):
               bv.get('byteOffset', 0)+a.get('byteOffset', 0)+bv['byteLength']]

prim = j['meshes'][0]['primitives'][0]
pos = np.frombuffer(acc_bytes(prim['attributes']['POSITION']), dtype=np.float32).reshape(-1, 3).copy()
nor = np.frombuffer(acc_bytes(prim['attributes']['NORMAL']), dtype=np.float32).reshape(-1, 3).copy()
uv = np.frombuffer(acc_bytes(prim['attributes']['TEXCOORD_0']), dtype=np.float32).reshape(-1, 2).copy()
idx = np.frombuffer(acc_bytes(prim['indices']), dtype=np.uint32).reshape(-1, 3).copy()

cent = pos[idx].mean(1)
bad = (cent[:, 0] < -X_CUT) & (cent[:, 1] < Y_CUT) & (cent[:, 1] > 0.40)
# ponta do cotoco abaixo de y .40, sem cortar coxa/tanga (x > -.145)
bad |= (cent[:, 0] < -0.145) & (cent[:, 1] <= 0.40) & (cent[:, 1] > 0.28)
good = (cent[:, 0] > X_CUT) & (cent[:, 1] < Y_CUT) & (cent[:, 1] > 0.28)
print(f'tris total {len(idx)}, removidos (cotoco) {bad.sum()}, espelhados (braço bom) {good.sum()}')

# Vértices do braço bom espelhados em x (normais idem), winding invertido.
good_tris = idx[good]
used, inv = np.unique(good_tris, return_inverse=True)
mir_pos = pos[used].copy(); mir_pos[:, 0] *= -1
mir_nor = nor[used].copy(); mir_nor[:, 0] *= -1
mir_uv = uv[used].copy()
mir_idx = (inv.reshape(-1, 3)[:, [0, 2, 1]] + len(pos)).astype(np.uint32)

new_pos = np.vstack([pos, mir_pos]).astype(np.float32)
new_nor = np.vstack([nor, mir_nor]).astype(np.float32)
new_uv = np.vstack([uv, mir_uv]).astype(np.float32)
new_idx = np.vstack([idx[~bad], mir_idx]).astype(np.uint32)
print(f'verts {len(pos)} -> {len(new_pos)}, tris {len(idx)} -> {len(new_idx)}')

# Reconstrói o binário: atributos novos + imagens originais copiadas.
chunks, views = [], []
def add(data: bytes, target=None):
    pad = (-len(data)) % 4
    views.append({'buffer': 0, 'byteOffset': sum(len(c) for c in chunks),
                  'byteLength': len(data), **({'target': target} if target else {})})
    chunks.append(data + b'\0' * pad)
    return len(views) - 1

# Imagens primeiro (mantém índices 0..2 dos bufferViews originais de imagem).
img_views = []
for img in j['images']:
    bv = j['bufferViews'][img['bufferView']]
    img_views.append(add(buf[bv.get('byteOffset', 0):bv.get('byteOffset', 0)+bv['byteLength']]))
for img, v in zip(j['images'], img_views):
    img['bufferView'] = v
pos_v = add(new_pos.tobytes(), 34962)
nor_v = add(new_nor.tobytes(), 34962)
uv_v = add(new_uv.tobytes(), 34962)
idx_v = add(new_idx.tobytes(), 34963)
j['bufferViews'] = views
j['accessors'] = [
    {'bufferView': pos_v, 'byteOffset': 0, 'componentType': 5126, 'count': len(new_pos),
     'type': 'VEC3', 'max': new_pos.max(0).tolist(), 'min': new_pos.min(0).tolist()},
    {'bufferView': nor_v, 'byteOffset': 0, 'componentType': 5126, 'count': len(new_nor),
     'type': 'VEC3', 'max': [1.0, 1.0, 1.0], 'min': [-1.0, -1.0, -1.0]},
    {'bufferView': uv_v, 'byteOffset': 0, 'componentType': 5126, 'count': len(new_uv),
     'type': 'VEC2', 'max': [1.0, 1.0], 'min': [0.0, 0.0]},
    {'bufferView': idx_v, 'byteOffset': 0, 'componentType': 5125, 'count': new_idx.size,
     'type': 'SCALAR', 'max': [int(new_idx.max())], 'min': [0]},
]
prim['attributes'] = {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}
prim['indices'] = 3
binary = b''.join(chunks)
j['buffers'] = [{'byteLength': len(binary)}]
j['extensionsUsed'] = [e for e in j.get('extensionsUsed', []) if e != 'FB_ngon_encoding']

js = json.dumps(j).encode()
js += b' ' * ((-len(js)) % 4)
out = (b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(binary))
       + struct.pack('<I', len(js)) + b'JSON' + js
       + struct.pack('<I', len(binary)) + b'BIN\0' + binary)
open(DST, 'wb').write(out)
print(DST, len(out), 'bytes')

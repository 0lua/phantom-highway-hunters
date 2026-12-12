#!/usr/bin/env python3
"""Corrige o braço cotoco do lobisomem do Tripo.

O braço esquerdo (x<0) termina no antebraço (~y .45 da altura), sem
mão/garra; o direito (x>0) vai até ~y .35 com garra completa.
Correção v9: reconstrói os DOIS braços a partir do braço bom inteiro.
As tentativas anteriores (v7/v8) só espelhavam os triângulos com
centroide x>.12 — a superfície interna do braço bom ficava de fora, a
cópia nascia fina/vertical e o lado original, cheio e afastado; o Paulo
viu "do mesmo jeito" nas duas. Agora a região do braço é definida por
centroide x>.085 (.42<y<.80, ombro/juba incluídos) e x>.125 abaixo de
y .42 (mão/garra, sem pegar coxa/tanga): remove-se essa região dos dois
lados e inserem-se duas cópias do lado bom (original + espelhada), com
leve redução de largura (x escalado .93 a partir da borda x=.085) para o
braço não ficar afastado demais. Simetria visual total de frente.

Uso: python3 modelos-3d/corrigir_braco_lobisomem.py [entrada] [saida]
"""
import json, struct, sys
import numpy as np

SRC = sys.argv[1] if len(sys.argv) > 1 else 'modelos-3d/lobisomem-bruto.glb'
DST = sys.argv[2] if len(sys.argv) > 2 else 'modelos-3d/lobisomem-braco-corrigido.glb'
X_CUT, Y_CUT = 0.085, 0.80
ARM_SCALE = 0.93  # largura do braço reconstruído (a partir da borda)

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
def arm_region(c, side):
    x, y = c[:, 0] * side, c[:, 1]
    return (((y >= 0.42) & (y < Y_CUT) & (x > X_CUT))
            | ((y >= 0.27) & (y < 0.42) & (x > 0.125)))
good = arm_region(cent, 1)
bad = good | arm_region(cent, -1)
print(f'tris total {len(idx)}, removidos (2 braços) {bad.sum()}, fonte (braço bom) {good.sum()}')

# Duas cópias do braço bom: original e espelhada, ambas levemente mais
# estreitas (escala em x a partir da borda, que fica fixa na emenda).
good_tris = idx[good]
used, inv = np.unique(good_tris, return_inverse=True)
base_pos = pos[used].copy()
base_pos[:, 0] = X_CUT + (base_pos[:, 0] - X_CUT) * ARM_SCALE
mir_pos = base_pos.copy(); mir_pos[:, 0] *= -1
mir_nor = nor[used].copy(); mir_nor[:, 0] *= -1
arm_idx = inv.reshape(-1, 3).astype(np.uint32)
right_idx = arm_idx + len(pos)
left_idx = arm_idx[:, [0, 2, 1]] + len(pos) + len(used)

new_pos = np.vstack([pos, base_pos, mir_pos]).astype(np.float32)
new_nor = np.vstack([nor, nor[used], mir_nor]).astype(np.float32)
new_uv = np.vstack([uv, uv[used], uv[used]]).astype(np.float32)
new_idx = np.vstack([idx[~bad], right_idx, left_idx]).astype(np.uint32)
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

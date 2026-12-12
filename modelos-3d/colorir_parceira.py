#!/usr/bin/env python3
"""Colore o GLB sem textura da parceira (MeshShift figurine) projetando as
imagens de referência frente/costas sobre a malha e removendo a base.

Faces voltadas para +Z recebem UV da imagem frontal; faces para -Z, da
imagem das costas (u espelhado). É uma projeção ortográfica alinhada pela
caixa envolvente — aproximação honesta enquanto não há lane texturizada.
"""
import numpy as np, trimesh
from PIL import Image

BASE_TOP = 0.0047  # topo do disco da estatueta (medido por histograma)

def alpha_bbox(path):
    im = Image.open(path).convert('RGBA')
    a = np.asarray(im)[:, :, 3]
    ys, xs = np.where(a > 20)
    return im, (xs.min(), ys.min(), xs.max(), ys.max())

def fill_background(im):
    """Estende as cores do personagem sobre o fundo escuro (por linha),
    para as laterais da malha não amostrar o fundo da referência."""
    a = np.asarray(im.convert('RGB')).astype(np.float64)
    mask = (a.max(2) > 85) | (a.max(2) - a.min(2) > 35)
    out = a.copy()
    H, W = mask.shape
    for y in range(H):
        xs = np.where(mask[y])[0]
        if len(xs) == 0:
            continue
        # preenche fora do intervalo com a cor da borda mais próxima
        out[y, :xs.min()] = a[y, xs.min()]
        out[y, xs.max()+1:] = a[y, xs.max()]
        # buracos internos (entre pernas/braços): interpola
        idx = np.arange(W)
        for ch in range(3):
            out[y, :, ch] = np.interp(idx, xs, a[y, xs, ch])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))

def main():
    sc = trimesh.load('modelos-3d/parceira-bruta.glb', force='scene')
    g = list(sc.geometry.values())[0]
    v = np.asarray(g.vertices, dtype=np.float64)
    f = np.asarray(g.faces)
    # remove base: faces com centroide abaixo do topo do disco
    cent = v[f].mean(axis=1)
    keep = cent[:, 1] >= BASE_TOP
    f = f[keep]
    # limpa vértices órfãos
    used = np.unique(f)
    remap = -np.ones(len(v), dtype=int); remap[used] = np.arange(len(used))
    v = v[used]; f = remap[f]
    print('faces apos remover base:', len(f), 'bounds', v.min(0), v.max(0))

    xmin, ymin, zmin = v.min(0); xmax, ymax, zmax = v.max(0)
    # normais por face
    a, b, c = v[f[:,0]], v[f[:,1]], v[f[:,2]]
    n = np.cross(b-a, c-a); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

    front_im, fb = alpha_bbox('referencias-recortes/parceira-frente.png')
    back_im, bb = alpha_bbox('referencias-recortes/parceira-costas.png')
    print('bbox frente', fb, front_im.size, 'costas', bb, back_im.size)

    def uv_for(im, bbox, flip_x):
        W, H = im.size
        x0, y0, x1, y1 = bbox
        u_model = (v[:,0] - xmin) / (xmax - xmin)
        if flip_x: u_model = 1 - u_model
        u = (x0 + u_model * (x1 - x0)) / W
        t = (v[:,1] - ymin) / (ymax - ymin)  # 0 pés, 1 cabeça
        vv = (y0 + t * (y1 - y0)) / H  # trimesh inverte v na exportacao
        return np.stack([u, vv], axis=1)

    parts = []
    for name, mask, im, bbox, flip in [
        ('frente', n[:,2] >= 0, front_im, fb, False),
        ('costas', n[:,2] < 0, back_im, bb, True),
    ]:
        faces = f[mask]
        uv = uv_for(im, bbox, flip)
        # fundo da referência é escuro: clareia um pouco via material branco
        mat = trimesh.visual.material.PBRMaterial(
            baseColorTexture=fill_background(im), roughnessFactor=0.85, metallicFactor=0.0)
        mesh = trimesh.Trimesh(vertices=v, faces=faces, process=False)
        mesh.visual = trimesh.visual.TextureVisuals(uv=uv, material=mat)
        parts.append(mesh)
        print(name, len(faces), 'faces')
    out = trimesh.Scene(parts)
    out.export('modelos-3d/parceira-colorida.glb')
    print('exportado modelos-3d/parceira-colorida.glb')

if __name__ == '__main__':
    main()

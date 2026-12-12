#!/usr/bin/env python3
"""Gera GLB via HF Space trellis-community/TRELLIS (anonimo, cota ZeroGPU).
Uso: gerar_trellis.py saida.glb frente.png [costas.png ...]
"""
import json, sys, time, uuid
import requests

BASE = "https://trellis-community-trellis.hf.space"
SESS = uuid.uuid4().hex

def fn_index(name):
    cfg = requests.get(f"{BASE}/config", timeout=60).json()
    for d in cfg["dependencies"]:
        if d.get("api_name") == name:
            return d["id"]
    raise SystemExit(f"endpoint {name} nao encontrado")

def call(name, data, timeout=900):
    r = requests.post(f"{BASE}/gradio_api/queue/join",
                      json={"data": data, "fn_index": fn_index(name), "session_hash": SESS},
                      timeout=60)
    r.raise_for_status()
    print(f"[{name}] na fila: {r.text[:200]}", flush=True)
    with requests.get(f"{BASE}/gradio_api/queue/data",
                      params={"session_hash": SESS}, stream=True, timeout=timeout) as s:
        for line in s.iter_lines(decode_unicode=True):
            if not line or not line.startswith("data:"):
                continue
            ev = json.loads(line[5:])
            msg = ev.get("msg")
            if msg == "process_completed":
                if not ev.get("success", True):
                    raise SystemExit(f"[{name}] falhou: {json.dumps(ev)[:2000]}")
                return ev["output"]["data"]
            if msg in ("queue_full", "unexpected_error"):
                raise SystemExit(f"[{name}] {msg}: {json.dumps(ev)[:1000]}")
            print(f"[{name}] {msg} rank={ev.get('rank')} eta={ev.get('rank_eta')}", flush=True)
    raise SystemExit(f"[{name}] stream terminou sem resultado")

def upload(path):
    with open(path, "rb") as f:
        r = requests.post(f"{BASE}/gradio_api/upload",
                          files={"files": (path.split("/")[-1], f, "image/png")}, timeout=120)
    r.raise_for_status()
    p = r.json()[0]
    print(f"upload {path} -> {p}", flush=True)
    return {"path": p, "meta": {"_type": "gradio.FileData"}, "orig_name": path.split("/")[-1]}

def main():
    out, imgs = sys.argv[1], sys.argv[2:]
    call("start_session", [])
    processed = []
    for img in imgs:
        fd = upload(img)
        res = call("preprocess_image", [fd])
        # retorno: imagem mascarada (dict) ou lista
        item = res[0] if isinstance(res, list) else res
        if isinstance(item, dict) and item.get("path"):
            processed.append({"path": item["path"], "meta": {"_type": "gradio.FileData"},
                              "orig_name": img.split("/")[-1]})
            print(f"preprocess ok: {item['path']}", flush=True)
        else:
            print(f"preprocess retorno inesperado, usando original: {str(res)[:300]}", flush=True)
            processed.append(fd)
    multi = [{"image": p, "caption": None} for p in processed] if len(processed) > 1 else None
    data = [processed[0], multi, 0, 7.5, 12, 3.0, 12, "stochastic", 0.95, 1024]
    res = call("generate_and_extract_glb", data, timeout=1800)
    print("resultado:", json.dumps(res)[:2000], flush=True)
    # procurar path/url de .glb no retorno
    glb = None
    def walk(o):
        nonlocal glb
        if isinstance(o, dict):
            for k in ("path", "url"):
                v = o.get(k)
                if isinstance(v, str) and v.lower().endswith(".glb"):
                    glb = v
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(res)
    if not glb:
        raise SystemExit("GLB nao encontrado no retorno")
    url = glb if glb.startswith("http") else f"{BASE}/gradio_api/file={glb}"
    print("baixando", url, flush=True)
    r = requests.get(url, timeout=300)
    r.raise_for_status()
    with open(out, "wb") as f:
        f.write(r.content)
    print(f"OK {out} {len(r.content)} bytes", flush=True)

if __name__ == "__main__":
    main()

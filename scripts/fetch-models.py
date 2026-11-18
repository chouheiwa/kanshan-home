"""下载 Poly Haven（CC0）家具模型的 1k glTF 到 public/models/<id>/。用法：python3 scripts/fetch-models.py id1 id2 ..."""
import json, os, sys, urllib.request

UA = {"User-Agent": "Mozilla/5.0 (model-fetch)"}

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()

for mid in sys.argv[1:]:
    files = json.loads(get(f"https://api.polyhaven.com/files/{mid}"))
    g = files["gltf"]["1k"]["gltf"]
    out = os.path.join("public/models", mid)
    os.makedirs(out, exist_ok=True)
    name = os.path.basename(g["url"])
    with open(os.path.join(out, "model.gltf"), "wb") as f:
        # 统一命名为 model.gltf；内部引用的 bin/贴图保持原相对路径
        f.write(get(g["url"]))
    for rel, info in g.get("include", {}).items():
        dest = os.path.normpath(os.path.join(out, rel))
        if not dest.startswith(os.path.normpath(out)):
            raise SystemExit(f"unsafe path {rel}")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as f:
            f.write(get(info["url"]))
    print("ok", mid, name)

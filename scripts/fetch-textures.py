"""下载 Poly Haven（CC0）PBR 贴图（2k jpg：漫反射 / 粗糙度 / OpenGL 法线）到 render/textures/<id>/。
用法：python3 scripts/fetch-textures.py laminate_floor_02 large_floor_tiles_02"""
import json, os, sys, urllib.request

UA = {"User-Agent": "Mozilla/5.0 (texture-fetch)"}
MAPS = {"Diffuse": "diff", "Rough": "rough", "nor_gl": "nor"}

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()

for tid in sys.argv[1:]:
    files = json.loads(get(f"https://api.polyhaven.com/files/{tid}"))
    out = os.path.join("render/textures", tid)
    os.makedirs(out, exist_ok=True)
    for key, short in MAPS.items():
        entry = files.get(key, {}).get("2k", {}).get("jpg")
        if not entry:
            print("missing", tid, key)
            continue
        with open(os.path.join(out, f"{short}.jpg"), "wb") as f:
            f.write(get(entry["url"]))
    print("ok", tid)

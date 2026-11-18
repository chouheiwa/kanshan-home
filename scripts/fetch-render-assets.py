"""一次下载后端效果图需要的全部 Poly Haven（CC0）素材：
- PBR 贴图（2k jpg：漫反射 / 粗糙度 / OpenGL 法线）→ render/textures/<id>/
- 天空 HDRI（2k hdr）→ render/hdri/sky_2k.hdr
用法：python3 scripts/fetch-render-assets.py"""
import json, os, urllib.request

UA = {"User-Agent": "Mozilla/5.0 (asset-fetch)"}
TEXTURES = ["laminate_floor_02", "long_white_tiles", "oak_veneer_01"]
HDRI = "kloofendal_48d_partly_cloudy_puresky"
MAPS = {"Diffuse": "diff", "Rough": "rough", "nor_gl": "nor"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()


for tid in TEXTURES:
    out = os.path.join("render/textures", tid)
    if all(os.path.exists(os.path.join(out, f"{s}.jpg")) for s in MAPS.values()):
        print("skip", tid)
        continue
    files = json.loads(get(f"https://api.polyhaven.com/files/{tid}"))
    os.makedirs(out, exist_ok=True)
    for key, short in MAPS.items():
        with open(os.path.join(out, f"{short}.jpg"), "wb") as f:
            f.write(get(files[key]["2k"]["jpg"]["url"]))
    print("ok", tid)

hdr = "render/hdri/sky_2k.hdr"
if os.path.exists(hdr):
    print("skip", HDRI)
else:
    os.makedirs("render/hdri", exist_ok=True)
    files = json.loads(get(f"https://api.polyhaven.com/files/{HDRI}"))
    with open(hdr, "wb") as f:
        f.write(get(files["hdri"]["2k"]["hdr"]["url"]))
    print("ok", HDRI)

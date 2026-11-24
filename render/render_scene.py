"""
Blender 后端渲染：读取 scene.json，搭建室内场景并用 Cycles 渲染成照片级效果图。

用法：
  Blender -b --factory-startup -P render/render_scene.py -- <scene.json>

坐标约定：scene.json 使用 three.js 坐标（Y 向上，单位米，家具局部 +z 为正面），
这里统一换算到 Blender（Z 向上）：three (x, y, z) → Blender (x, -z, y)；绕 Y 的旋转角 = 绕 Z 的旋转角。
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index("--") + 1 :]
S = json.load(open(ARGS[0], encoding="utf-8"))
H = S["wallHeight"]
T = 0.12  # 墙厚


def log(msg):
    print(f"[kanshan] {msg}", flush=True)


def V(x, y, z):
    return Vector((x, -z, y))


# ---------------------------------------------------------------- 渲染设置

bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.render.engine = "CYCLES"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    gpu_ready = False
    for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            matched = [d for d in prefs.devices if d.type == backend]
            if matched:
                for d in prefs.devices:
                    d.use = d.type == backend
                scn.cycles.device = "GPU"
                log(f"GPU enabled: {backend} ({len(matched)} device(s))")
                gpu_ready = True
                break
        except Exception:
            continue
    if not gpu_ready:
        scn.cycles.device = "CPU"
        log("GPU unavailable, falling back to CPU")
except Exception as e:  # 没有 GPU 就退回 CPU
    log(f"GPU unavailable: {e}")

q = S["quality"]
scn.cycles.samples = q["samples"]
scn.cycles.use_adaptive_sampling = True
scn.cycles.adaptive_threshold = 0.015
scn.cycles.use_denoising = True
scn.cycles.denoiser = "OPENIMAGEDENOISE"
scn.cycles.max_bounces = 8
scn.cycles.diffuse_bounces = 5
scn.cycles.glossy_bounces = 4
scn.cycles.transparent_max_bounces = 8
scn.cycles.caustics_reflective = False
scn.cycles.caustics_refractive = False
scn.cycles.blur_glossy = 1.0
scn.cycles.sample_clamp_indirect = 8.0
scn.render.resolution_x = q["width"]
scn.render.resolution_y = q["height"]
scn.render.resolution_percentage = 100
scn.render.image_settings.file_format = "PNG"
scn.render.filepath = S["output"]
try:
    scn.view_settings.view_transform = "AgX"
    scn.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass
scn.view_settings.exposure = -0.2


# ---------------------------------------------------------------- 材质


def lin(hexstr):
    """sRGB 十六进制 → 线性 RGBA"""
    h = hexstr.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1.0,)


def darker(hexstr, k=0.75):
    h = hexstr.lstrip("#")
    return "#" + "".join(f"{max(0, min(255, int(int(h[i:i+2], 16) * k))):02x}" for i in (0, 2, 4))


def principled(name, color="#ffffff", rough=0.5, metallic=0.0, sheen=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metallic
    if sheen:
        b.inputs["Sheen Weight"].default_value = sheen
    if coat:
        b.inputs["Coat Weight"].default_value = coat
    return m, b


_cache = {}


def mat_paint(color="#f2efe9", pattern="plain"):
    key = ("paint", color, pattern)
    if key not in _cache:
        m, b = principled("paint", color, rough=0.82)
        nt = m.node_tree
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 180
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.04
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
        if pattern in ("linen", "stripe"):
            texture = noise
            if pattern == "stripe":
                texture = nt.nodes.new("ShaderNodeTexWave")
                texture.bands_direction = "X"
                texture.inputs["Scale"].default_value = 3.5
                coords = nt.nodes.new("ShaderNodeTexCoord")
                nt.links.new(coords.outputs["Object"], texture.inputs["Vector"])
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            red, green, blue, _ = lin(color)
            ramp.color_ramp.elements[0].color = (red * 0.76, green * 0.76, blue * 0.76, 1.0)
            ramp.color_ramp.elements[1].color = (red, green, blue, 1.0)
            nt.links.new(texture.outputs["Fac"], ramp.inputs["Fac"])
            nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
        _cache[key] = m
    return _cache[key]


def mat_wood(color):
    """实木/饰面：Poly Haven 木纹贴图提供明暗与纹理，色相饱和度取商品颜色"""
    key = ("wood", color)
    if key not in _cache:
        m, b = principled("wood", color, rough=0.42, coat=0.2)
        folder = S["assets"]["woodFurniture"]
        if os.path.exists(os.path.join(folder, "diff.jpg")) and os.path.exists(os.path.join(folder, "nor.jpg")):
            nt = m.node_tree
            tc = nt.nodes.new("ShaderNodeTexCoord")
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (1.2, 1.2, 1.2)  # 橡木饰面贴图（约 1m 一张）
            nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

            def tex(fname, non_color):
                n = nt.nodes.new("ShaderNodeTexImage")
                n.image = bpy.data.images.load(os.path.join(folder, fname), check_existing=True)
                n.projection = "BOX"
                n.projection_blend = 0.2
                if non_color:
                    n.image.colorspace_settings.name = "Non-Color"
                nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
                return n

            diff = tex("diff.jpg", False)
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "COLOR"
            mix.inputs["Factor"].default_value = 0.9
            nt.links.new(diff.outputs["Color"], mix.inputs["A"])
            mix.inputs["B"].default_value = lin(color)
            # 按商品颜色的亮度整体提亮/压暗
            base = lin(color)
            lum = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2]
            gain = nt.nodes.new("ShaderNodeMix")
            gain.data_type = "RGBA"
            gain.blend_type = "MULTIPLY"
            gain.inputs["Factor"].default_value = 1.0
            g = max(0.35, min(2.2, lum / 0.2))
            gain.inputs["B"].default_value = (g, g, g, 1)
            nt.links.new(mix.outputs["Result"], gain.inputs["A"])
            nt.links.new(gain.outputs["Result"], b.inputs["Base Color"])
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = 0.08
            nt.links.new(tex("nor.jpg", True).outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
        _cache[key] = m
    return _cache[key]


def mat_fabric(color, coarse=False):
    key = ("fabric", color, coarse)
    if key not in _cache:
        m, b = principled("fabric", color, rough=0.95, sheen=0.6)
        nt = m.node_tree
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 260 if not coarse else 90
        noise.inputs["Detail"].default_value = 6
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.12 if not coarse else 0.35
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
        _cache[key] = m
    return _cache[key]


def mat_simple(color, rough=0.5, metallic=0.0, tag="simple"):
    key = (tag, color, rough, metallic)
    if key not in _cache:
        _cache[key] = principled(tag, color, rough=rough, metallic=metallic)[0]
    return _cache[key]


def mat_emit(color="#fff1dc", strength=6.0):
    m, b = principled("emit", color, rough=1)
    b.inputs["Emission Color"].default_value = lin(color)
    b.inputs["Emission Strength"].default_value = strength
    return m


def mat_image(folder, scale, tag, fallback_color="#c9a27a"):
    """Poly Haven PBR 贴图，用物体坐标（米）平铺；scale = 每米重复次数；缺少贴图时降级为纯色材质"""
    key = ("img", folder)
    if key in _cache:
        return _cache[key]
    m, b = principled(tag, fallback_color, rough=0.5)
    if os.path.exists(os.path.join(folder, "diff.jpg")) and os.path.exists(os.path.join(folder, "rough.jpg")) and os.path.exists(os.path.join(folder, "nor.jpg")):
        nt = m.node_tree
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale, scale)
        nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

        def tex(fname, non_color):
            n = nt.nodes.new("ShaderNodeTexImage")
            n.image = bpy.data.images.load(os.path.join(folder, fname))
            if non_color:
                n.image.colorspace_settings.name = "Non-Color"
            nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
            return n

        nt.links.new(tex("diff.jpg", False).outputs["Color"], b.inputs["Base Color"])
        rough = tex("rough.jpg", True)
        nt.links.new(rough.outputs["Color"], b.inputs["Roughness"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tex("nor.jpg", True).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    _cache[key] = m
    return m


def _tiling_brick_material(name, spec, is_wall=False):
    """基于 room floorTiling / wallTiling 参数生成程序化 Brick / Wood 材质节点"""
    material = spec.get("material", "porcelain")
    pattern = spec.get("pattern", "straight")
    tile_w = max(0.05, float(spec.get("tileW", 600)) / 1000.0)
    tile_h = max(0.05, float(spec.get("tileH", 600)) / 1000.0)
    grout_m = max(0.0, float(spec.get("groutMm", 2.0)) / 1000.0)
    color = spec.get("color", "#e8e3da")
    grout_color = spec.get("groutColor", "#cfc9be")
    ox = float(spec.get("originX") or 0.0)
    oz = float(spec.get("originZ") or 0.0)
    rot_deg = float(spec.get("rotationDeg") or 0.0)

    key = ("tiling", is_wall, material, pattern, round(tile_w, 4), round(tile_h, 4), round(grout_m, 4), color, grout_color, round(ox, 3), round(oz, 3), round(rot_deg, 1))
    if key in _cache:
        return _cache[key]

    if material == "wood":
        rough, coat = 0.38, 0.18
    elif material == "porcelain":
        rough, coat = 0.22, 0.25
    elif material == "ceramic":
        rough, coat = 0.30, 0.20
    elif material == "stone":
        rough, coat = 0.46, 0.06
    else:
        rough, coat = 0.52, 0.04

    m, b = principled(name, color, rough=rough, coat=coat)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")

    vec_out = tc.outputs["Object"]
    if is_wall:
        # 墙面贴砖面板的局部坐标：X=沿墙水平方向，Z=竖直高度 → 映射到 Brick 的 (X, Y)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
        if pattern == "vbrick":
            nt.links.new(sep.outputs["Z"], comb.inputs["X"])
            nt.links.new(sep.outputs["X"], comb.inputs["Y"])
        else:
            nt.links.new(sep.outputs["X"], comb.inputs["X"])
            nt.links.new(sep.outputs["Z"], comb.inputs["Y"])
        nt.links.new(sep.outputs["Y"], comb.inputs["Z"])
        vec_out = comb.outputs["Vector"]

    mp = nt.nodes.new("ShaderNodeMapping")
    if not is_wall:
        mp.inputs["Location"].default_value = (-ox, oz, 0.0)
        angle = math.radians(rot_deg + (45.0 if pattern == "diagonal" else 0.0))
        mp.inputs["Rotation"].default_value = (0.0, 0.0, angle)
    nt.links.new(vec_out, mp.inputs["Vector"])

    brick = nt.nodes.new("ShaderNodeTexBrick")
    if pattern in ("brick", "vbrick"):
        brick.offset = 0.5
        brick.offset_frequency = 2
    elif pattern == "stagger_369":
        brick.offset = 1.0 / 3.0
        brick.offset_frequency = 3
    else:
        brick.offset = 0.0
        brick.offset_frequency = 2
    brick.inputs["Scale"].default_value = 1.0
    if is_wall and pattern == "vbrick":
        brick.inputs["Brick Width"].default_value = tile_h
        brick.inputs["Row Height"].default_value = tile_w
    else:
        brick.inputs["Brick Width"].default_value = tile_w
        brick.inputs["Row Height"].default_value = tile_h
    brick.inputs["Mortar Size"].default_value = max(0.0008, grout_m) if grout_m > 0 else 0.0005
    brick.inputs["Mortar Smooth"].default_value = 0.1
    brick.inputs["Color1"].default_value = lin(color)
    brick.inputs["Color2"].default_value = lin(darker(color, 0.89 if material == "wood" else 0.94))
    brick.inputs["Mortar"].default_value = lin(grout_color)
    nt.links.new(mp.outputs["Vector"], brick.inputs["Vector"])

    if material == "wood":
        # 木地板 / 木纹砖：叠加沿板长方向的程序化木纹波浪纹理
        wmp = nt.nodes.new("ShaderNodeMapping")
        wmp.inputs["Scale"].default_value = (1.6, 12.0, 1.0)
        nt.links.new(mp.outputs["Vector"], wmp.inputs["Vector"])
        wave = nt.nodes.new("ShaderNodeTexWave")
        wave.wave_type = "BANDS"
        wave.bands_direction = "Y"
        wave.inputs["Scale"].default_value = 2.8
        wave.inputs["Distortion"].default_value = 4.5
        wave.inputs["Detail"].default_value = 4.0
        nt.links.new(wmp.outputs["Vector"], wave.inputs["Vector"])

        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (0.76, 0.72, 0.68, 1.0)
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 0.35
        nt.links.new(brick.outputs["Color"], mix.inputs["A"])
        nt.links.new(ramp.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    else:
        # 瓷砖 / 岩板 / 石材：叠加细微石纹噪点
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 42.0 if material == "stone" else 5.5
        noise.inputs["Detail"].default_value = 5.0
        nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])

        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = lin(darker(color, 0.86 if material == "stone" else 0.92))
        ramp.color_ramp.elements[1].color = lin(color)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MIX"
        mix.inputs["Factor"].default_value = 0.14 if material == "stone" else 0.08
        nt.links.new(brick.outputs["Color"], mix.inputs["A"])
        nt.links.new(ramp.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.invert = True
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])

    _cache[key] = m
    return m


def mat_tiling_floor(spec):
    return _tiling_brick_material("tiling_floor", spec, is_wall=False)


def mat_tiling_wall(spec):
    return _tiling_brick_material("tiling_wall", spec, is_wall=True)


# ---------------------------------------------------------------- 几何工具


def link(obj):
    scn.collection.objects.link(obj)
    return obj


def poly_mesh(name, pts, y, flip=False, mat=None):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts = [bm.verts.new(V(p["x"], y, p["z"])) for p in pts]
    f = bm.faces.new(verts)
    bm.normal_update()
    if (f.normal.z < 0) != flip:
        f.normal_flip()
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    if mat:
        o.data.materials.append(mat)
    return o


def box(name, size, loc=(0, 0, 0), mat=None, bevel=0.0, parent=None):
    """size/loc 用 three 局部坐标（w, h, d）/（x, y, z）"""
    w, h, d = size
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h))
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    o.location = V(*loc)
    if mat:
        o.data.materials.append(mat)
    if bevel > 0:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = min(bevel, w / 2.2, h / 2.2, d / 2.2)
        mod.segments = 3
        mod.limit_method = "ANGLE"
    # 只有倒角的家具件做平滑；墙、天花这类大方块平滑会让法线插值成斜的，产生漏光和发灰的渐变
    if bevel > 0:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent:
        o.parent = parent
    return o


def cyl(name, r1, r2, h, loc, mat, parent=None, verts=32):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=h, location=V(*loc))
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    if parent:
        o.parent = parent
        o.location = V(*loc)
    return o


def sphere(name, r, loc, mat, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=V(*loc), segments=48, ring_count=24)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    if parent:
        o.parent = parent
        o.location = V(*loc)
    return o


# ---------------------------------------------------------------- 户型

log("building rooms")
wood = mat_image(S["assets"]["wood"], 0.55, "floor_wood")
tiles = mat_image(S["assets"]["tiles"], 0.9, "floor_tiles")
finishes = S.get("finishes", {})
if finishes.get("floor") == "walnut":
    wood = mat_wood("#8f6245")
elif finishes.get("floor") == "tile":
    wood = tiles
for i, r in enumerate(S["rooms"]):
    ft = r.get("floorTiling")
    if ft:
        floor_mat = mat_tiling_floor(ft)
    else:
        floor_mat = wood if r["kind"] in ("living", "bedroom", "other") else tiles
    poly_mesh(f"floor_{i}", r["polygon"], 0.0, mat=floor_mat)

# 整个户型包围盒上加一块屋顶、下加一块地基，堵住房间之间的漏光缝
allx = [p["x"] for r in S["rooms"] for p in r["polygon"]]
allz = [p["z"] for r in S["rooms"] for p in r["polygon"]]
bw, bd = max(allx) - min(allx) + 1, max(allz) - min(allz) + 1
bcx, bcz = (max(allx) + min(allx)) / 2, (max(allz) + min(allz)) / 2
box("roof", (bw, 0.2, bd), (bcx, H + 0.1, bcz), mat_paint("#f7f5f1"))  # 统一的天花板
box("slab", (bw, 0.2, bd), (bcx, -0.1005, bcz), mat_simple("#77736c", 0.9, tag="slab"))
box("ground", (600, 0.2, 600), (bcx, -40, bcz), mat_simple("#5f665a", 0.95, tag="ground"))  # 高层公寓：窗外地面在 40m 以下，挡住 HDRI 下半球

wall_mat = mat_paint(finishes.get("wallColor", "#f1ede6"), finishes.get("wallpaper", "plain"))
base_mat = mat_simple("#e9e5de", 0.35, tag="baseboard")
walls = []
for i, s in enumerate(S["walls"]):
    a, b = s["a"], s["b"]
    L = math.hypot(b["x"] - a["x"], b["z"] - a["z"])
    ang = math.atan2(b["z"] - a["z"], b["x"] - a["x"])
    mx, mz = (a["x"] + b["x"]) / 2, (a["z"] + b["z"]) / 2
    w = box(f"wall_{i}", (L + T, H + 0.15, T), (mx, (H + 0.15) / 2, mz), wall_mat)  # 顶部插进屋顶板，避免接缝漏光
    w.rotation_euler = (0, 0, ang)  # three 绕 Y 的 -ang 对应 Blender 绕 Z 的 +ang（因为 z 轴取反）
    bb = box(f"base_{i}", (L + T, 0.09, T + 0.02), (mx, 0.045, mz), base_mat)
    bb.rotation_euler = (0, 0, ang)
    walls.append((w, a, b))

# 房间墙面贴砖饰面板（仅当 room.wallTiling 存在时启用，默认无缝回退到 finishes 乳胶漆墙面）
for ri, r in enumerate(S["rooms"]):
    wt = r.get("wallTiling")
    if not wt:
        continue
    pts = r["polygon"]
    if len(pts) < 3:
        continue
    # 估算多边形有向面积以确定每条边的朝内法线
    area2 = sum(pts[k]["x"] * pts[(k + 1) % len(pts)]["z"] - pts[(k + 1) % len(pts)]["x"] * pts[k]["z"] for k in range(len(pts)))
    sign = 1.0 if area2 >= 0 else -1.0
    bottom_m = max(0.0, float(wt.get("bottomM") or 0.0))
    top_m = min(H, float(wt.get("topM") or H))
    h_span = top_m - bottom_m
    if h_span <= 0.05:
        continue
    wmat = mat_tiling_wall(wt)
    inset = T / 2 + 0.003
    for ei in range(len(pts)):
        a = pts[ei]
        b = pts[(ei + 1) % len(pts)]
        L = math.hypot(b["x"] - a["x"], b["z"] - a["z"])
        if L <= 0.12:
            continue
        ux, uz = (b["x"] - a["x"]) / L, (b["z"] - a["z"]) / L
        # 朝房间内部法线
        nx, nz = -uz * sign, ux * sign
        ang = math.atan2(b["z"] - a["z"], b["x"] - a["x"])
        # 挖除本墙段上的门洞（0–2.1m 高度区间）
        cuts = []
        if bottom_m < 2.1:
            for dg in S.get("doors", []):
                da, db = dg["a"], dg["b"]
                dmx, dmz = (da["x"] + db["x"]) / 2, (da["z"] + db["z"]) / 2
                dist = abs((dmx - a["x"]) * -uz + (dmz - a["z"]) * ux)
                if dist < 0.2:
                    t0 = (da["x"] - a["x"]) * ux + (da["z"] - a["z"]) * uz
                    t1 = (db["x"] - a["x"]) * ux + (db["z"] - a["z"]) * uz
                    s0, s1 = max(0.0, min(t0, t1)), min(L, max(t0, t1))
                    if s1 - s0 > 0.05:
                        cuts.append((s0, s1))
        cuts.sort()
        spans = []
        cur = 0.0
        for s0, s1 in cuts:
            if s0 > cur + 0.04:
                spans.append((cur, s0))
            cur = max(cur, s1)
        if L > cur + 0.04:
            spans.append((cur, L))
        for si, (s0, s1) in enumerate(spans):
            sl = s1 - s0
            sm = (s0 + s1) / 2
            px = a["x"] + ux * sm + nx * inset
            pz = a["z"] + uz * sm + nz * inset
            panel = box(f"wall_tile_{ri}_{ei}_{si}", (sl, h_span, 0.004), (px, bottom_m + h_span / 2, pz), wmat)
            panel.rotation_euler = (0, 0, ang)
            walls.append((panel, a, b))

# 门楣：门洞 2.1m 以上补墙
for i, dg in enumerate(S.get("doors", [])):
    a, b = dg["a"], dg["b"]
    L = math.hypot(b["x"] - a["x"], b["z"] - a["z"])
    ang = math.atan2(b["z"] - a["z"], b["x"] - a["x"])
    cx_, cz_ = (a["x"] + b["x"]) / 2, (a["z"] + b["z"]) / 2
    lt = box(f"lintel_{i}", (L, H - 2.1, T), (cx_, (H + 2.1) / 2, cz_), wall_mat)
    lt.rotation_euler = (0, 0, ang)
    # 普通门洞装一扇关着的白色门（门框 + 门扇 + 把手）；宽洞（露台推拉门、开放式厨房）保持敞开
    if L <= 1.0:
        frame = mat_simple("#efede8", 0.35, tag="doorframe")
        for side in (-1, 1):
            f = box(f"jamb_{i}_{side}", (0.04, 2.1, T + 0.02), (cx_ + math.cos(ang) * side * (L / 2 - 0.02), 1.05, cz_ + math.sin(ang) * side * (L / 2 - 0.02)), frame)
            f.rotation_euler = (0, 0, ang)
        hd = box(f"head_{i}", (L, 0.04, T + 0.02), (cx_, 2.08, cz_), frame)
        hd.rotation_euler = (0, 0, ang)
        leaf = box(f"door_{i}", (L - 0.08, 2.04, 0.04), (cx_, 1.03, cz_), mat_simple("#f4f2ee", 0.4, tag="doorleaf"), bevel=0.004)
        leaf.rotation_euler = (0, 0, ang)
        metal = mat_simple("#b8b6b0", 0.25, 0.9, tag="metal")
        nx, nz = -math.sin(ang), math.cos(ang)
        for side in (-1, 1):
            hx = cx_ + math.cos(ang) * (L / 2 - 0.12) + nx * side * 0.04
            hz = cz_ + math.sin(ang) * (L / 2 - 0.12) + nz * side * 0.04
            h = box(f"handle_{i}_{side}", (0.13, 0.02, 0.02), (hx, 1.0, hz), metal, bevel=0.005)
            h.rotation_euler = (0, 0, ang)

# 窗：在外墙上用布尔挖洞，加窗框
frame_mat = mat_simple("#d9d8d4", 0.3, 0.6, tag="frame")
for i, win in enumerate(S["windows"]):
    a, b = win["a"], win["b"]
    W = math.hypot(b["x"] - a["x"], b["z"] - a["z"])
    ang = math.atan2(b["z"] - a["z"], b["x"] - a["x"])
    mx, mz = (a["x"] + b["x"]) / 2, (a["z"] + b["z"]) / 2
    cy = win["sill"] + win["height"] / 2
    cutter = box(f"win_cut_{i}", (W, win["height"], 0.8), (mx, cy, mz))
    cutter.rotation_euler = (0, 0, ang)
    cutter.hide_render = True
    cutter.display_type = "WIRE"
    for w, wa, wb in walls:
        # 窗所在的墙：中点到墙线距离很小、且在墙段范围内
        L = math.hypot(wb["x"] - wa["x"], wb["z"] - wa["z"])
        ux, uz = (wb["x"] - wa["x"]) / L, (wb["z"] - wa["z"]) / L
        t = (mx - wa["x"]) * ux + (mz - wa["z"]) * uz
        dist = abs((mx - wa["x"]) * -uz + (mz - wa["z"]) * ux)
        if dist < 0.15 and -0.1 < t < L + 0.1:
            mod = w.modifiers.new(f"win{i}", "BOOLEAN")
            mod.operation = "DIFFERENCE"
            mod.object = cutter
            mod.solver = "EXACT"
    # 窗框（四边 + 中梃）
    ft = 0.05
    for name, size, off in [
        ("top", (W + ft * 2, ft, 0.08), (0, win["height"] / 2 + ft / 2)),
        ("bot", (W + ft * 2, ft, 0.08), (0, -win["height"] / 2 - ft / 2)),
        ("l", (ft, win["height"], 0.08), (-W / 2 - ft / 2, 0)),
        ("r", (ft, win["height"], 0.08), (W / 2 + ft / 2, 0)),
        ("mid", (0.035, win["height"], 0.06), (0, 0)),
    ]:
        dx, dy = off
        fx = mx + math.cos(ang) * dx
        fz = mz + math.sin(ang) * dx
        f = box(f"frame_{i}_{name}", size, (fx, cy + dy, fz), frame_mat, bevel=0.006)
        f.rotation_euler = (0, 0, ang)
    # 窗台
    sill = box(f"sill_{i}", (W + 0.2, 0.03, 0.22), (mx + win["inward"]["x"] * 0.06, win["sill"] - 0.015, mz + win["inward"]["z"] * 0.06), mat_simple("#f4f2ee", 0.25, tag="sill"), bevel=0.008)
    sill.rotation_euler = (0, 0, ang)

# ---------------------------------------------------------------- Stage 5: 吊顶与背景墙（可选，缺省 100% 向后兼容）


def poly_prism(name, pts, y_bottom, depth, mat=None):
    """沿 +Y（Blender +Z）将二维多边形挤出成实体块。"""
    if len(pts) < 3 or depth <= 0.005:
        return None
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bot = [bm.verts.new(V(p["x"], y_bottom, p["z"])) for p in pts]
    top = [bm.verts.new(V(p["x"], y_bottom + depth, p["z"])) for p in pts]
    try:
        bm.faces.new(bot)
        bm.faces.new(list(reversed(top)))
        n = len(pts)
        for idx in range(n):
            nxt = (idx + 1) % n
            bm.faces.new([bot[idx], bot[nxt], top[nxt], top[idx]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    except ValueError:
        bm.free()
        return None
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    if mat:
        o.data.materials.append(mat)
    return o


def build_ring_bands(prefix, outer_pts, inner_pts, y_bottom, depth, mat):
    """将外环与内环之间的周边吊顶拆成逐边梯形棱柱，兼容凸/L形多边形且避免打洞退化。"""
    if len(outer_pts) < 3 or len(outer_pts) != len(inner_pts) or depth <= 0.005:
        return
    n = len(outer_pts)
    for idx in range(n):
        nxt = (idx + 1) % n
        quad = [outer_pts[idx], outer_pts[nxt], inner_pts[nxt], inner_pts[idx]]
        poly_prism(f"{prefix}_{idx}", quad, y_bottom, depth, mat)


cw = S.get("ceilingWall")
if cw:
    log("building ceiling & feature walls")
    slab_h = float(cw.get("slabHeightM") or H)
    cove_emit = mat_emit("#ffd58a", 5.5)
    dl_bezel_mat = mat_simple("#2c2a27", 0.45, 0.25, tag="dl_bezel")
    dl_lens_mat = mat_emit("#ffe2aa", 4.2)

    for ri, cr in enumerate(cw.get("rooms", [])):
        style = cr.get("style", "flat")
        drop_m = max(0.0, float(cr.get("dropMm") or 0) / 1000.0)
        cmat = mat_paint(cr.get("accentColor") or "#f8f6f1")
        poly = cr.get("polygon") or []
        inner = cr.get("innerPolygon") or []

        if style == "flat" and drop_m > 0.01:
            poly_prism(f"ceil_flat_{ri}", poly, slab_h - drop_m, drop_m, cmat)
        elif style == "suspended":
            target_poly = inner if len(inner) >= 3 else poly
            d_eff = max(0.06, drop_m)
            poly_prism(f"ceil_susp_{ri}", target_poly, slab_h - d_eff, d_eff, cmat)
        elif style == "double_eyelid" and len(inner) >= 3:
            steps = cr.get("eyelidStepsMm") or []
            outer_d = float(steps[1]) / 1000.0 if len(steps) >= 2 else max(0.05, drop_m)
            inner_d = float(steps[0]) / 1000.0 if len(steps) >= 1 else max(0.04, drop_m - 0.035)
            build_ring_bands(f"ceil_eye_out_{ri}", poly, inner, slab_h - outer_d, max(0.05, outer_d), cmat)
            build_ring_bands(f"ceil_eye_step_{ri}", poly, inner, slab_h - inner_d - 0.012, max(0.03, inner_d), mat_paint("#f1ede4"))
        elif len(inner) >= 3:
            d_eff = max(0.08, drop_m)
            build_ring_bands(f"ceil_cove_{ri}", poly, inner, slab_h - d_eff, d_eff, cmat)

        cb = cr.get("curtainBox")
        if cb:
            ca, cb_b, cin = cb["a"], cb["b"], cb["inward"]
            clen = math.hypot(cb_b["x"] - ca["x"], cb_b["z"] - ca["z"])
            if clen >= 0.1:
                cang = math.atan2(cb_b["z"] - ca["z"], cb_b["x"] - ca["x"])
                cd = float(cb.get("depthMm") or 180) / 1000.0
                ch = float(cb.get("dropMm") or 200) / 1000.0
                mx = (ca["x"] + cb_b["x"]) / 2.0 + cin["x"] * cd
                mz = (ca["z"] + cb_b["z"]) / 2.0 + cin["z"] * cd
                baffle = box(f"curtain_box_{ri}", (clen, ch, 0.036), (mx, slab_h - ch / 2.0, mz), cmat)
                baffle.rotation_euler = (0, 0, cang)

        for ci, seg in enumerate(cr.get("coveSegments", [])):
            sa, sb = seg["a"], seg["b"]
            slen = math.hypot(sb["x"] - sa["x"], sb["z"] - sa["z"])
            if slen < 0.05:
                continue
            sang = math.atan2(sb["z"] - sa["z"], sb["x"] - sa["x"])
            smx, smz = (sa["x"] + sb["x"]) / 2.0, (sa["z"] + sb["z"]) / 2.0
            strip = box(f"cove_led_{ri}_{ci}", (slen, 0.016, 0.018), (smx, float(seg["elevationM"]), smz), cove_emit)
            strip.rotation_euler = (0, 0, sang)

        for di, dl in enumerate(cr.get("downlights", [])):
            dx, dy, dz = float(dl["x"]), float(dl["y"]), float(dl["z"])
            cyl(f"dl_bezel_{ri}_{di}", 0.052, 0.052, 0.008, (dx, dy - 0.004, dz), dl_bezel_mat, verts=16)
            cyl(f"dl_lens_{ri}_{di}", 0.036, 0.036, 0.004, (dx, dy - 0.008, dz), dl_lens_mat, verts=16)

    for fi, fw in enumerate(cw.get("featureWalls", [])):
        wa, wu, winw = fw["wallA"], fw["wallU"], fw["inward"]
        ang = math.atan2(wu["z"], wu["x"])
        local_z_dot = -wu["z"] * winw["x"] + wu["x"] * winw["z"]
        side = 1.0 if local_z_dot >= 0 else -1.0
        base_z = side * (T / 2.0 + 0.004)
        fw_root = bpy.data.objects.new(f"feature_wall_{fi}", None)
        link(fw_root)
        fw_root.location = V(wa["x"], 0.0, wa["z"])
        fw_root.rotation_euler = (0, 0, ang)

        for pi, p in enumerate(fw.get("panels", [])):
            pw = float(p["s1"]) - float(p["s0"])
            ph = float(p["y1"]) - float(p["y0"])
            if pw < 0.02 or ph < 0.02:
                continue
            role = p.get("role", "paint")
            pdepth = 0.018 if role == "stone" else (0.008 if role == "backing" else 0.006)
            pmat = mat_simple(p["color"], 0.32, 0.04, tag=f"fw_{role}") if role == "stone" else mat_paint(p["color"])
            box(f"fw_panel_{fi}_{pi}", (pw, ph, pdepth), ((p["s0"] + p["s1"]) / 2.0, (p["y0"] + p["y1"]) / 2.0, base_z + side * (pdepth / 2.0)), pmat, parent=fw_root)

        slat_mat = mat_wood(fw.get("accentColor") or "#b88b5a")
        for si, sl in enumerate(fw.get("slats", [])):
            sw = float(sl["s1"]) - float(sl["s0"])
            sh = float(sl["y1"]) - float(sl["y0"])
            if sw < 0.005 or sh < 0.02:
                continue
            box(f"fw_slat_{fi}_{si}", (sw, sh, 0.024), ((sl["s0"] + sl["s1"]) / 2.0, (sl["y0"] + sl["y1"]) / 2.0, base_z + side * 0.02), slat_mat, bevel=0.002, parent=fw_root)

        mold_mat = mat_paint("#f6f3ed")
        for mi, mf in enumerate(fw.get("moldingFrames", [])):
            mw = float(mf["s1"]) - float(mf["s0"])
            mh = float(mf["y1"]) - float(mf["y0"])
            if mw < 0.06 or mh < 0.06:
                continue
            bar, mdepth = 0.024, 0.015
            mz = base_z + side * (0.006 + mdepth / 2.0)
            mcx, mcy = (mf["s0"] + mf["s1"]) / 2.0, (mf["y0"] + mf["y1"]) / 2.0
            box(f"fw_mt_{fi}_{mi}", (mw, bar, mdepth), (mcx, mf["y1"] - bar / 2.0, mz), mold_mat, parent=fw_root)
            box(f"fw_mb_{fi}_{mi}", (mw, bar, mdepth), (mcx, mf["y0"] + bar / 2.0, mz), mold_mat, parent=fw_root)
            box(f"fw_ml_{fi}_{mi}", (bar, mh, mdepth), (mf["s0"] + bar / 2.0, mcy, mz), mold_mat, parent=fw_root)
            box(f"fw_mr_{fi}_{mi}", (bar, mh, mdepth), (mf["s1"] - bar / 2.0, mcy, mz), mold_mat, parent=fw_root)

        fc = fw.get("floatingConsole")
        if fc:
            fcx = (fc["s0"] + fc["s1"]) / 2.0
            fcy = float(fc["elevationM"]) + float(fc["heightM"]) / 2.0
            fcz = base_z + side * (float(fc["depthM"]) / 2.0 + 0.012)
            box(f"fw_console_{fi}", (float(fc["widthM"]), float(fc["heightM"]), float(fc["depthM"])), (fcx, fcy, fcz), mat_wood(fc.get("color") or "#8c6b4d"), bevel=0.008, parent=fw_root)
            if fw.get("ledBacklight"):
                box(f"fw_console_led_{fi}", (float(fc["widthM"]) * 0.92, 0.01, 0.014), (fcx, float(fc["elevationM"]) - 0.006, base_z + side * (float(fc["depthM"]) * 0.45)), cove_emit, parent=fw_root)

# ---------------------------------------------------------------- 光照

lighting_cfg = S.get("lighting")
world = bpy.data.worlds.new("world")
scn.world = world
world.use_nodes = True
wn = world.node_tree
bg = wn.nodes["Background"]
if lighting_cfg and isinstance(lighting_cfg.get("envIntensity"), (int, float)):
    bg.inputs["Strength"].default_value = max(0.2, min(1.8, float(lighting_cfg["envIntensity"]) * 2.0))
else:
    bg.inputs["Strength"].default_value = 1.0
if os.path.exists(S["assets"]["hdri"]):
    env = wn.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(S["assets"]["hdri"])
    wn.links.new(env.outputs["Color"], bg.inputs["Color"])
else:
    if lighting_cfg and lighting_cfg.get("skyColorHex"):
        bg.inputs["Color"].default_value = lin(lighting_cfg["skyColorHex"])
    else:
        bg.inputs["Color"].default_value = (0.78, 0.84, 0.92, 1.0)

# 太阳：优先按 Stage 6 日照分析 sunVector3D / sunColorHex 定向；无 lighting 配置时保持原窗口斜射回退
if lighting_cfg and lighting_cfg.get("sunVector3D"):
    sx, sy, sz = lighting_cfg["sunVector3D"]
    # sunVector3D 指向太阳，光线传播方向为其反方向 (-sx, -sy, -sz) → Blender (-sx, sz, -sy)
    d = Vector((-float(sx), float(sz), -max(0.12, float(sy)))).normalized()
    is_day = bool(lighting_cfg.get("isDaylight", True))
    alt_deg = float(lighting_cfg.get("altitudeDeg") or 35.0)
    scale = float(lighting_cfg.get("sunIntensityScale") or 1.0)
    sun = bpy.data.lights.new("sun", "SUN")
    if is_day:
        alt_fac = max(0.2, math.sin(math.radians(max(4.0, alt_deg))))
        sun.energy = max(0.35, 4.8 * alt_fac * scale)
        sun.color = lin(lighting_cfg.get("sunColorHex") or "#fff2db")[:3]
    else:
        sun.energy = 0.25
        sun.color = lin(lighting_cfg.get("skyColorHex") or "#9fb4d9")[:3]
    sun.angle = math.radians(1.5)
    so = link(bpy.data.objects.new("sun", sun))
    so.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
elif S.get("sunInward"):
    n = S["sunInward"]
    d = Vector((n["x"], -n["z"], -0.75)).normalized()  # 光线方向（Blender 坐标，朝房内、向下）
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 4.5
    sun.angle = math.radians(1.5)
    sun.color = (1.0, 0.95, 0.87)
    so = link(bpy.data.objects.new("sun", sun))
    so.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

# 吸顶补光：每个房间一块面光源；有 Stage 6 lighting 分析时按房间色温与流明自动驱动
room_lights_by_id = {rm["roomId"]: rm for rm in (lighting_cfg.get("rooms", []) if lighting_cfg else []) if rm.get("roomId")}
for i, r in enumerate(S["rooms"]):
    xs = [p["x"] for p in r["polygon"]]
    zs = [p["z"] for p in r["polygon"]]
    cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
    area = (max(xs) - min(xs)) * (max(zs) - min(zs))
    li = bpy.data.lights.new(f"ceil_{i}", "AREA")
    li.shape = "RECTANGLE"
    li.size = max(0.4, (max(xs) - min(xs)) * 0.4)
    li.size_y = max(0.4, (max(zs) - min(zs)) * 0.4)
    rl = room_lights_by_id.get(r.get("id"))
    if rl:
        lumens = float(rl.get("totalLumens") or (area * 180.0))
        li.energy = max(4.0, lumens / 28.0)
        li.color = lin(rl.get("colorHex") or "#ffe6cc")[:3]
    else:
        li.energy = 6 * area
        li.color = (1.0, 0.9, 0.78)
    lo = link(bpy.data.objects.new(f"ceil_{i}", li))
    lo.location = V(cx, H - 0.03, cz)  # 面光源默认朝 -Z（向下）
    lo.visible_camera = False  # 只当补光，不在画面里露出发光板
    lo.visible_glossy = False

# ---------------------------------------------------------------- 家具

WOODY = ("oak", "walnut", "wood", "bamboo", "pine", "veneer")


def woody(m):
    return any(w in m.lower() for w in WOODY)


def item_root(it):
    e = bpy.data.objects.new(f"item_{it['uid']}", None)
    link(e)
    e.location = V(it["x"], 0, it["z"])
    e.rotation_euler = (0, 0, math.radians(it["rot"]))
    return e


def leg(root, lx, lz, h, color, r=0.022):
    cyl("leg", r, r * 0.75, h, (lx, h / 2, lz), mat_simple(color, 0.4, tag="leg"), parent=root, verts=16)


def build_procedural(it, root):
    w, d, h, color, shape = it["w"], it["d"], it["h"], it["color"], it["shape"]
    wd = woody(it["material"])
    legc = "#9b7650" if wd else "#2e2e30"
    body = mat_wood(color) if wd else mat_simple(color, 0.4, tag="lacquer")
    if shape == "sofa":
        leg_h, arm = 0.1, 0.16
        seat_w = w - arm * 2
        n = 3 if seat_w > 1.6 else 2
        cw = seat_w / n
        for sx in (-1, 1):
            for sz in (-1, 1):
                leg(root, sx * (w - 0.12) / 2, sz * (d - 0.12) / 2, leg_h, legc)
        fab = mat_fabric(color)
        box("base", (w, 0.2, d), (0, leg_h + 0.1, 0), mat_fabric(darker(color, 0.9)), 0.04, root)
        for i in range(n):
            box("seat", (cw - 0.015, 0.16, d - 0.24), (-seat_w / 2 + cw * (i + 0.5), leg_h + 0.28, 0.1), fab, 0.06, root)
            box("back", (cw - 0.02, h - leg_h - 0.3, 0.2), (-seat_w / 2 + cw * (i + 0.5), leg_h + 0.28 + (h - leg_h - 0.3) / 2, -d / 2 + 0.17), fab, 0.08, root)
        box("backframe", (w, h - leg_h - 0.12, 0.14), (0, leg_h + (h - leg_h - 0.12) / 2 + 0.05, -d / 2 + 0.07), mat_fabric(darker(color, 0.92)), 0.05, root)
        for sx in (-1, 1):
            box("arm", (arm, 0.42, d), (sx * (w - arm) / 2, leg_h + 0.27, 0), fab, 0.06, root)
    elif shape == "bed":
        fh = 0.28
        frame = mat_wood(color) if wd else mat_fabric(color)
        box("frame", (w, fh, d), (0, fh / 2, 0), frame, 0.02, root)
        box("mattress", (w - 0.08, 0.22, d - 0.12), (0, fh + 0.1, 0.03), mat_fabric("#f6f3ec"), 0.07, root)
        # 被子：从床尾盖到枕头前，四边垂下，床头一侧翻折；床尾再搭一条颜色更深的盖毯
        duvet_d = d * 0.7
        dz = d / 2 - duvet_d / 2 + 0.02
        box("duvet", (w - 0.02, 0.12, duvet_d), (0, fh + 0.24, dz), mat_fabric("#eeeae2"), 0.055, root)
        box("duvet_fold", (w - 0.02, 0.05, 0.28), (0, fh + 0.32, dz - duvet_d / 2 + 0.14), mat_fabric("#e4ded3"), 0.024, root)
        box("throw", (w + 0.02, 0.05, 0.42), (0, fh + 0.32, d / 2 - 0.3), mat_fabric(darker(color, 0.75) if wd else "#8b8f96", coarse=True), 0.024, root)
        box("headboard", (w + 0.04, h, 0.1), (0, h / 2, -d / 2 + 0.05), mat_wood(darker(color, 0.92)) if wd else mat_fabric(color), 0.04, root)
        for sx in (-1, 1):
            box("pillow", (w * 0.38, 0.13, 0.36), (sx * w * 0.23, fh + 0.27, -d / 2 + 0.34), mat_fabric("#fbfaf7"), 0.06, root)
    elif shape in ("table", "desk"):
        top_t = 0.035
        if shape == "table" and abs(w - d) < 0.01:
            cyl("top", w / 2, w / 2, top_t, (0, h - top_t / 2, 0), body, root, 64)
            cyl("stem", 0.16, 0.05, h - top_t, (0, (h - top_t) / 2, 0), mat_simple(legc, 0.4, tag="leg"), root)
        else:
            box("top", (w, top_t, d), (0, h - top_t / 2, 0), body, 0.008, root)
            for sx in (-1, 1):
                for sz in (-1, 1):
                    leg(root, sx * (w - 0.1) / 2, sz * (d - 0.1) / 2, h - top_t, darker(color, 0.9) if wd else legc, 0.024)
    elif shape == "chair":
        m = mat_wood(color) if wd else mat_fabric(color)
        box("seat", (w, 0.05, d * 0.9), (0, 0.45, 0.02), m, 0.02, root)
        box("back", (w * 0.9, h - 0.5, 0.04), (0, 0.5 + (h - 0.5) / 2, -d / 2 + 0.04), m, 0.02, root)
        for sx in (-1, 1):
            for sz in (-1, 1):
                leg(root, sx * (w - 0.08) / 2, sz * (d - 0.08) / 2, 0.45, darker(color, 0.9) if wd else legc, 0.018)
    elif shape == "wardrobe":
        box("body", (w, h, d), (0, h / 2, 0), body, 0.01, root)
        box("gap", (0.006, h - 0.04, 0.004), (0, h / 2, d / 2 + 0.001), mat_simple(darker(color, 0.5), tag="gap"), 0, root)
        for sx in (-1, 1):
            box("handle", (0.014, 0.32, 0.02), (sx * 0.05, h * 0.52, d / 2 + 0.015), mat_simple("#b9b4ab", 0.25, 0.9, tag="metal"), 0.004, root)
    elif shape == "shelf":
        sm = mat_wood(color)
        for i in range(6):
            box("board", (w, 0.025, d), (0, 0.0125 + i * (h - 0.025) / 5, 0), sm, 0.004, root)
        for sx in (-1, 1):
            box("side", (0.025, h, d), (sx * (w - 0.025) / 2, h / 2, 0), mat_wood(darker(color, 0.92)), 0.004, root)
        palette = ["#8a5a44", "#3f5a6b", "#c9b48c", "#6d7d5a", "#a8a39a"]
        for i in (1, 2, 3):
            for j in range(6):
                bh = 0.22 + ((i * 7 + j * 3) % 5) * 0.015
                box("book", (0.04, bh, d * 0.7), (-w / 2 + 0.08 + j * 0.06, i * (h - 0.025) / 5 + 0.025 + bh / 2, 0), mat_simple(palette[(i + j) % 5], 0.8, tag="book"), 0.003, root)
    elif shape == "lamp":
        paper = "paper" in it["material"].lower()
        if h > 1.0:
            cyl("base", 0.18, 0.16, 0.03, (0, 0.015, 0), mat_simple("#9b7650" if paper else "#e8e4dc", 0.4, tag="lampbase"), root)
            cyl("pole", 0.012, 0.012, h, (0, h / 2, 0), mat_simple("#9b7650" if paper else color, 0.3, 0.0 if paper else 0.8, tag="pole"), root, 12)
            sphere("shade", 0.22, (0, h - 0.2, 0), mat_emit("#ffe2b8", 4.0), root)
            pl = bpy.data.lights.new("lamp", "POINT")
            pl.energy = 35
            pl.color = (1.0, 0.82, 0.6)
            pl.shadow_soft_size = 0.2
            po = link(bpy.data.objects.new("lamp_light", pl))
            po.parent = root
            po.location = V(0, h - 0.2, 0)
        else:
            # 台灯：矮底座 + 小灯罩 + 柔和点光源
            cyl("base", min(0.08, w * 0.32), min(0.04, w * 0.16), h * 0.5, (0, h * 0.25, 0), mat_simple("#d8d2c6", 0.4, tag="lampbase"), root, 24)
            cyl("shade", w * 0.45, w * 0.28, h * 0.42, (0, h * 0.72, 0), mat_emit("#ffe5c2", 3.0), root, 28)
            pl = bpy.data.lights.new("table_lamp", "POINT")
            pl.energy = 12
            pl.color = (1.0, 0.85, 0.65)
            pl.shadow_soft_size = 0.12
            po = link(bpy.data.objects.new("lamp_light", pl))
            po.parent = root
            po.location = V(0, h * 0.7, 0)
    elif shape == "rug":
        box("rug", (w, 0.014, d), (0, 0.008, 0), mat_fabric(color, coarse=True), 0.006, root)
    elif shape == "cushion":
        box("cushion", (w, h, d), (0, h / 2, 0), mat_fabric(color), min(0.05, h / 2.2), root)
    else:  # cabinet / nightstand
        for sx in (-1, 1):
            for sz in (-1, 1):
                leg(root, sx * (w - 0.06) / 2, sz * (d - 0.06) / 2, 0.08, legc, 0.015)
        box("body", (w, h - 0.08, d), (0, 0.08 + (h - 0.08) / 2, 0), body, 0.012, root)
        box("line", (w - 0.04, 0.005, 0.004), (0, 0.08 + (h - 0.08) * 0.62, d / 2 + 0.001), mat_simple(darker(color, 0.55), tag="gap"), 0, root)


def build_model(it, root):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=it["model"])
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    pts = []
    for o in new:
        if o.type == "MESH":
            pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    if not pts:
        return
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    size = mx - mn
    center = (mn + mx) / 2
    fit = bpy.data.objects.new("fit", None)
    link(fit)
    fit.parent = root
    # Blender 里 x=宽、y=深、z=高
    fit.scale = (it["w"] / size.x, it["d"] / size.y, it["h"] / size.z)
    for o in new:
        if o.parent is None:
            o.parent = fit
            o.location = o.location - Vector((center.x, center.y, mn.z))
        if o.type == "MESH":
            for p in o.data.polygons:
                p.use_smooth = True


log(f"placing {len(S['items'])} items")
for it in S["items"]:
    root = item_root(it)
    if it["model"] and os.path.exists(it["model"]):
        try:
            build_model(it, root)
            continue
        except Exception as e:
            log(f"model failed, fallback to procedural: {e}")
    build_procedural(it, root)

# ---------------------------------------------------------------- 相机

c = S["camera"]
cam = bpy.data.cameras.new("cam")
cam.sensor_fit = "VERTICAL"
cam.angle_y = math.radians(c["fovV"])
cam.clip_start = 0.05
co = link(bpy.data.objects.new("cam", cam))
co.location = V(*c["pos"])
direction = V(*c["target"]) - co.location
if c.get("panorama"):
    cam.type = "PANO"
    cam.panorama_type = "EQUIRECTANGULAR"
    direction.z = 0
    if direction.length < 1e-6:
        direction.y = 1
co.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
scn.camera = co

log("rendering")
bpy.ops.render.render(write_still=True)
log(f"done {S['output']}")

"""
臺中水湳／逢甲／北屯區 5 棟代表性地標批次建模腳本 — Q 版低面數地標模型。
涵蓋:
  1. intercontinental-stadium (臺中洲際棒球場):棒球縫線外殼 + 綠茵內外野草皮 + 紅土鑽石內野 + 看台大棚 + 四座照明燈塔
  2. hanshin-intercontinental (漢神洲際購物廣場):11 層香檳白曲線精品百貨 + 水平玻璃光帶 + 崇德路酒紅入口中庭
  3. green-museumbrary (臺中綠美圖):妹島和世 8 棟錯落純白透光擴張網方盒 + 挑空基座柱列 + 灰綠入口雨遮
  4. taichung-icce (臺中國際會展中心):波浪「魔毯大屋頂」+ 挑高藍玻璃展館立面 + 暖木屋簷肋條
  5. decathlon-beitun (迪卡儂北屯店):3 層運動量販旗艦店 + 招牌寶藍白立面 + 屋頂空中運動場草皮跑道

所有建築底座向下延伸 2.8 m 實心裙腳,確保在 3D DTM 地形斜坡上絕不懸空(符合 landmark-models.test.ts ≥ -3.2 m 規範)。
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from common import (  # noqa: E402
    activate,
    box,
    export_glb,
    footprint_prism,
    join,
    load_footprint,
    min_area_rect,
    ring_area,
    mat,
    offset_ring,
    render_previews,
    reset,
    set_material,
    smooth,
    triangle_count,
)
from landmark_kit import AxisFrame, EdgeFrame, box_uv, edge_facing  # noqa: E402

SKIRT = 2.8


def safe_offset(ring, d):
    r = offset_ring(ring, d)
    return r if len(r) >= 3 else ring


def ring_bbox(ring):
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    return min(xs), min(ys), max(xs), max(ys)


def rbox(name, loc, size, material, rot_z=0.0):
    return box(name, size, loc, material, rot=(0.0, 0.0, rot_z))


def zcone(name, base_loc, r_bot, height, verts, material, r_top=None):
    cx, cy, z0 = base_loc
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts,
        radius1=r_bot,
        radius2=r_bot if r_top is None else r_top,
        depth=height,
        location=(cx, cy, z0 + height / 2.0),
    )
    o = bpy.context.active_object
    o.name = name
    set_material(o, material)
    smooth(o)
    return o


def add_mullions(parts, ring, z0, z1, step, half_w, m_mat, depth_in=-0.18, depth_out=0.14):
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        fr = EdgeFrame(a, b)
        if fr.len < 2.5:
            continue
        k = max(1, int(fr.len / step))
        for j in range(k + 1):
            u = -fr.len / 2 + fr.len * j / k
            parts.append(box_uv('mul', fr, u - half_w, u + half_w, depth_in, depth_out, z0, z1, m_mat))


def add_bands(parts, ring, zs, band_h, m_mat, outset=0.18):
    r = safe_offset(ring, outset)
    for z in zs:
        parts.append(footprint_prism('band', r, z, z + band_h, m_mat))


def finalize(parts, lid):
    model = join(parts, lid)
    activate(model)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return model


# 1. 臺中洲際棒球場(白色棒球縫線外牆 + 綠茵球場 + 紅土內野 + 藍色看台大棚 + 四座照明燈塔)
def build_stadium(fp):
    rings, H = load_footprint(fp, 'intercontinental-stadium')
    ring = rings[0]
    m_wall = mat('st_wall', '#EDEFF2', roughness=0.75)
    m_blue = mat('st_blue', '#1E4E8C', roughness=0.55)
    m_stitch = mat('st_stitch', '#C93B2B', roughness=0.6)
    m_grass = mat('st_grass', '#4E9A47', roughness=0.9)
    m_dirt = mat('st_dirt', '#C28B5B', roughness=0.9)
    m_roof = mat('st_roof', '#DCE3EA', roughness=0.65)
    m_tower = mat('st_tower', '#6B7785', roughness=0.5)
    m_light = mat('st_light', '#FFF6D6', roughness=0.3)
    m_entry = mat('st_entry', '#163A6B', roughness=0.55)

    parts = []
    # 外圈白色棒球場底座與外牆(貼合 OSM 球場外框)
    parts.append(footprint_prism('shell', ring, -SKIRT, 14.0, m_wall))
    add_bands(parts, ring, [6.0, 12.2], 1.4, m_blue, outset=0.35)
    # 內縮球場綠茵大草皮(模擬開放式碗狀球場)
    x0, y0, x1, y1 = ring_bbox(ring)
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    rad = min(x1 - x0, y1 - y0) * 0.36
    parts.append(zcone('field', (cx, cy, 13.8), rad, 0.5, 24, m_grass))
    # 紅土內野鑽石 + 白色本壘/壘包
    parts.append(rbox('infield', (cx - rad * 0.18, cy - rad * 0.18, 14.2), (rad * 0.62, rad * 0.62, 0.4), m_dirt, rot_z=math.radians(45)))
    parts.append(rbox('infield_grass', (cx - rad * 0.18, cy - rad * 0.18, 14.32), (rad * 0.42, rad * 0.42, 0.35), m_grass, rot_z=math.radians(45)))
    # 繞場半圓弧看台頂棚(集中在西南~東南本壘與一三壘側,外加經典紅色棒球縫線肋條)
    canopy_r = rad * 1.12
    for k in range(11):
        ang = math.radians(170 + k * 20)  # 從西側繞南側到東側
        px = cx + math.cos(ang) * canopy_r
        py = cy + math.sin(ang) * canopy_r
        parts.append(rbox(f'canopy_{k}', (px, py, 20.5), (18.0, 22.0, 2.2), m_roof, rot_z=ang))
        # 屋頂紅色棒球縫線條
        parts.append(rbox(f'stitch_{k}', (px, py, 21.8), (18.5, 1.4, 0.7), m_stitch, rot_z=ang))
    # 四座高聳棒球場照明燈塔(頂高 H = 32 m)
    for k, deg in enumerate((40, 135, 225, 315)):
        ang = math.radians(deg)
        tx = cx + math.cos(ang) * (rad * 1.08)
        ty = cy + math.sin(ang) * (rad * 1.08)
        parts.append(rbox(f'tower_{k}', (tx, ty, 22.0), (2.2, 2.2, H - 14.0), m_tower))
        parts.append(rbox(f'lamp_{k}', (tx, ty, H - 1.5), (7.5, 2.4, 3.0), m_light, rot_z=ang + math.pi / 2))
    # 東側(崇德路三段正面)深藍迎賓廣場大門雨遮(作為朝向特徵)
    front = edge_facing(ring, 90.0, min_len=8)
    if front:
        hw = min(front.len * 0.45, 20.0)
        parts.append(box_uv('entry', front, -hw, hw, 0, 2.4, 5.0, 8.5, m_entry))
    else:
        parts.append(rbox('entry', (x1 - 2.0, cy, 6.8), (4.0, 28.0, 3.6), m_entry))
    return finalize(parts, 'intercontinental-stadium'), H, 90.0


# 2. 漢神洲際購物廣場(11 層香檳白曲線精品百貨 + 水平玻璃光帶 + 崇德路酒紅入口中庭)
def build_hanshin(fp):
    rings, H = load_footprint(fp, 'hanshin-intercontinental')
    ring = rings[0]
    m_champ = mat('hs_champ', '#EFE9DF', roughness=0.7)
    m_gold = mat('hs_gold', '#C9A875', roughness=0.45)
    m_glass = mat('hs_glass', '#7FA5B8', roughness=0.22)
    m_wine = mat('hs_wine', '#8E3A59', roughness=0.55)
    m_roof = mat('hs_roof', '#C8C5BE', roughness=0.85)

    parts = []
    parts.append(footprint_prism('podium', ring, -SKIRT, 9.0, m_champ))
    parts.append(footprint_prism('body', ring, 9.0, H - 3.5, m_champ))
    parts.append(footprint_prism('crown', safe_offset(ring, -2.5), H - 3.5, H, m_roof))
    # 水平玻璃光帶與香檳金線條
    add_bands(parts, ring, [13.0, 22.0, 31.0, 40.0], 3.4, m_glass, outset=0.14)
    add_bands(parts, ring, [9.0, 17.5, 26.5, 35.5, H - 4.0], 0.9, m_gold, outset=0.28)
    # 東側正面(崇德路三段)大型酒紅精品入口中庭與雨遮
    front = edge_facing(ring, 90.0, min_len=15)
    if front:
        hw = min(front.len * 0.3, 24.0)
        parts.append(box_uv('atrium', front, -hw, hw, 0, 1.4, 0, H - 6.0, m_glass))
        parts.append(box_uv('entry', front, -hw * 0.85, hw * 0.85, 0, 2.5, 6.2, 8.2, m_wine))
    return finalize(parts, 'hanshin-intercontinental'), H, 90.0


# 3. 臺中綠美圖(妹島和世 8 棟錯落純白透光擴張網方盒 + 挑空柱列 + 灰綠入口雨遮)
def build_museumbrary(fp):
    rings, H = load_footprint(fp, 'green-museumbrary')
    # 本地 OSM 1307220340–346 共七個相連外環，343 為圖書館總館，345 為美術館。
    # 場館說明 https://tgm.taichung.gov.tw/zh/about 為八棟。西北雙翼在同一外環；
    # 只在上層沿窄接點分成兩個量體。分棟線、高差與入口表現為美術推估，不增畫基地。
    if len(rings) != 7:
        raise ValueError('綠美圖需重新建圖取得七個 OSM 外環')
    m_plaza = mat('gm_plaza', '#D5D8D4', roughness=0.85)
    m_white = mat('gm_white', '#F5F7F7', roughness=0.65)
    m_mesh = mat('gm_mesh', '#E2E9E8', roughness=0.4)
    m_glass = mat('gm_glass', '#9CC0C9', roughness=0.2)
    m_green = mat('gm_green', '#5E8C7F', roughness=0.65)

    parts = []
    # 用外環面積排序，避免原始 ways 先後順序變更時換錯量體。
    ordered = sorted(rings, key=ring_area)
    for ring in ordered:
        parts.append(footprint_prism('plinth', ring, -SKIRT, 0.36, m_plaza))
        # 柱距約 4.5 m。底層玻璃比上方白盒內縮，從道路可見挑空陰影。
        parts.append(footprint_prism('lobby', safe_offset(ring, -1.4), 0.36, 5.6, m_glass))
        add_mullions(parts, safe_offset(ring, -0.48), 0.36, 5.6, 4.5, 0.19, m_white)
        parts.append(footprint_prism('gallery', ring, 5.6, 6.2, m_white))

    wing = ordered[-1]
    left, right = (min(range(len(wing)), key=lambda i: math.dist(wing[i], point))
                   for point in [(-42.1, 29.0), (-34.5, 30.2)])
    left, right = sorted([left, right])
    wings = [wing[left:right + 1], wing[right:] + wing[:left + 1]]
    if min(map(ring_area, wings)) < 400 or abs(sum(map(ring_area, wings)) - ring_area(wing)) > 0.1:
        raise ValueError('綠美圖西北翼外環已變更，請重新核對分棟線')
    for i, (ring, rise) in enumerate(zip(ordered[:-1] + wings, [17, 19, 21, 19.5, H, 24, 18, 22.5])):
        panel = safe_offset(ring, -0.22)
        # 白色量體中間留連續高窗，屋頂以一圈薄白色收邊，無需透明混色。
        parts.append(footprint_prism('screen', panel, 6.2, rise - 3.6, m_white if i % 2 else m_mesh))
        add_mullions(parts, panel, 6.2, rise - 3.6, 4.8, 0.065, m_mesh if i % 2 else m_white, -0.05, 0.14)
        parts.append(footprint_prism('clerestory', safe_offset(ring, -0.55), rise - 3.6, rise - 2.1, m_glass))
        parts.append(footprint_prism('cap', panel, rise - 2.1, rise - 0.35, m_mesh))
        parts.append(footprint_prism('rim', safe_offset(ring, -0.08), rise - 0.35, rise, m_white))
    # 中科路側外緣，在朝東北且長度足夠的牆段中取最外側。避免把雨遮放進兩館之間。
    facades = [edge_facing(r, 45.0, min_len=8) for r in rings]
    front = max((f for f in facades if abs(f.bearing() - 45) < 35), key=lambda f: f.ox + f.oy)
    hw = min(front.len * 0.4, 14.0)
    parts.append(box_uv('entry', front, -hw, hw, -1.5, 2.2, 4.8, 5.5, m_green))
    return finalize(parts, 'green-museumbrary'), H, 45.0


def carpet_roof(ring, high, material):
    """沿實際屋頂長軸每隔約 6 m 切斷面，頂面連成起伏曲線，外緣逐段對齊會展中心輪廓。"""
    cx, cy, angle, length, _ = min_area_rect(ring)
    axis = AxisFrame(cx, cy, math.cos(angle), math.sin(angle))
    uv = [axis.uv(x, y) for x, y in ring]
    n = 2 * math.ceil(length / 12)
    sections = sorted({round(u, 5) for u, _ in uv} | {round(length * (i / n - 0.5), 5) for i in range(n + 1)})
    verts, faces = [], []
    prev = None
    for u in sections:
        samples = []
        for j, (x, y) in enumerate(uv):
            a, b = uv[j - 1]
            if abs(u - x) < 1e-5:
                samples.append(y)
            elif min(x, a) < u < max(x, a):
                samples.append(y + (u - x) * (b - y) / (a - x))
        # 最外端可能只有一點，使用三角扇收頭。
        lo, hi = min(samples), max(samples)
        cross = [lo, hi] if hi - lo > 0.001 else [lo]
        z = high - 4.4 * math.sin(3.5 * math.pi * u / length) ** 2
        idx = len(verts)
        verts.extend(axis.p(u, v, h) for h in (22.6, z) for v in cross)
        row = [idx, idx + len(cross) - 1, idx + len(cross) * 2 - 1, idx + len(cross)]
        if prev:
            for k in range(4):
                face = tuple(dict.fromkeys([prev[k - 1], prev[k], row[k], row[k - 1]]))
                if len(face) > 2:
                    faces.append(face)
        elif len(cross) == 2:
            faces.append(tuple(reversed(row)))
        prev = row
    if len(set(prev)) == 4:
        faces.append(tuple(prev))
    me = bpy.data.meshes.new('wave')
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new('wave', me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj


# 4. 臺中國際會展中心(波浪「魔毯大屋頂」+ 藍玻璃展館立面 + 暖木屋簷肋條)
def build_icce(fp):
    rings, H = load_footprint(fp, 'taichung-icce')
    ring = rings[0]
    m_base = mat('ic_base', '#D9DDE0', roughness=0.8)
    m_glass = mat('ic_glass', '#6F9DB5', roughness=0.22)
    m_roof = mat('ic_roof', '#F2F4F6', roughness=0.55)
    m_wood = mat('ic_wood', '#C79B6B', roughness=0.75)
    m_blue = mat('ic_blue', '#3A7CA5', roughness=0.55)

    parts = []
    parts.append(footprint_prism('plinth', ring, -SKIRT, 2.0, m_base))
    parts.append(footprint_prism('hall', safe_offset(ring, -1.5), 2.0, 20.5, m_glass))
    add_mullions(parts, safe_offset(ring, -1.3), 2.0, 20.5, 8.0, 0.35, m_roof)
    # 長軸取自外環。大屋頂從立面一路延伸到挑簷，保留暖木色底襯。
    parts.append(footprint_prism('soffit', safe_offset(ring, 0.8), 20.0, 22.6, m_wood))
    parts.append(carpet_roof(safe_offset(ring, 1.4), H, m_roof))
    # 北側(黎明路／中央公園側)鋼藍主入口雨遮
    front = edge_facing(ring, 340.0, min_len=20)
    if front:
        hw = min(front.len * 0.28, 30.0)
        parts.append(box_uv('entry', front, -hw, hw, -1.5, 2.4, 6.0, 8.2, m_blue))
        # 挑簷底的木色和雙層柱列提供近距離尺度。
        parts.append(box_uv('ceiling', front, -hw, hw, -1.5, 2.2, 5.72, 6.0, m_wood))
        for i in range(9):
            u = (i / 4 - 1) * (hw - 1.0)
            parts.append(box_uv('entry-column', front, u - 0.2, u + 0.2, 1.0, 1.4, 0.0, 5.72, m_roof))
            parts.append(box_uv('entry-head', front, u - 2.6, u + 2.6, -1.55, -1.25, 4.8, 5.2, m_wood))
    return finalize(parts, 'taichung-icce'), H, 340.0


# 5. 迪卡儂北屯店(3 層寶藍白運動量販旗艦店 + 屋頂空中運動場草皮與橘色跑道)
def build_decathlon(fp):
    rings, H = load_footprint(fp, 'decathlon-beitun')
    ring = rings[0]
    m_white = mat('dc_white', '#F0F2F5', roughness=0.75)
    m_blue = mat('dc_blue', '#0082C3', roughness=0.55)
    m_glass = mat('dc_glass', '#7EA8BE', roughness=0.25)
    m_turf = mat('dc_turf', '#43A047', roughness=0.9)
    m_track = mat('dc_track', '#E66A2C', roughness=0.85)
    m_entry = mat('dc_entry', '#006299', roughness=0.5)

    parts = []
    parts.append(footprint_prism('base', ring, -SKIRT, 4.5, m_glass))
    parts.append(footprint_prism('body', ring, 4.5, H - 1.0, m_white))
    # 繞行整棟的招牌迪卡儂寶藍上緣飾帶
    add_bands(parts, ring, [H - 3.6], 2.4, m_blue, outset=0.2)
    add_mullions(parts, ring, 0.0, 4.5, 5.0, 0.16, m_blue)
    # 屋頂特色空中運動場(綠草皮球場 + 橘色跑道邊框)
    parts.append(footprint_prism('track', safe_offset(ring, -2.0), H - 1.0, H - 0.3, m_track))
    parts.append(footprint_prism('turf', safe_offset(ring, -6.0), H - 0.4, H, m_turf))
    # 東北正面(中清路二段)深藍運動門廊雨遮
    front = edge_facing(ring, 30.0, min_len=15)
    if front:
        hw = min(front.len * 0.3, 18.0)
        parts.append(box_uv('entry', front, -hw, hw, 0, 2.4, 4.2, 5.8, m_entry))
    return finalize(parts, 'decathlon-beitun'), H, 30.0


BUILDERS = [
    ('intercontinental-stadium', build_stadium, True, 290),
    ('hanshin-intercontinental', build_hanshin, True, 250),
    ('green-museumbrary', build_museumbrary, True, 298),
    ('taichung-icce', build_icce, True, 680),
    ('decathlon-beitun', build_decathlon, True, 150),
]


if __name__ == '__main__':
    out_dir, preview_dir, footprint_path = sys.argv[sys.argv.index('--') + 1:][:3]
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(preview_dir, exist_ok=True)
    selected = sys.argv[sys.argv.index('--') + 4:]
    for lid, fn, do_preview, dist in BUILDERS:
        if selected and lid not in selected:
            continue
        reset()
        model, H, front_bearing = fn(footprint_path)
        tris = triangle_count([model])
        # 舊圖仍然指向單棟模型；新檔名使兩種地圖各自對位。
        filename = 'green-museumbrary-campus' if lid == 'green-museumbrary' else lid
        export_glb(os.path.join(out_dir, f'{filename}.glb'), [model])
        if do_preview:
            az = 90 - front_bearing
            render_previews(os.path.join(preview_dir, lid), target=(0, 0, H * 0.45), distance=dist, size=(1200, 800), views={
                'front34': (az - 35, 22),
            })
        print(f"MODEL_OK {lid} tris={tris}")

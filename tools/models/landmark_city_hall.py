"""
臺中市政府臺灣大道市政大樓(Weber + Hofer)— Q 版低面數地標模型。

依據:docs/art/landmarks-reference.md §4、§10(屋頂高 43.2 m;長 253 m 的低矮玻璃長條;
     正面(北北東、府前廣場)中央深色大方框;中段 1–3 樓挖空成川堂，上面像橋一樣跨過兩翼)
外框:data/landmarks/footprints-range-a.json 的 city-hall(矩形 253 × 52.4 m)
用法:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P tools/models/landmark_city_hall.py -- <輸出資料夾 public/models/landmarks> <預覽圖資料夾> <外框檔>
輸出:city-hall.glb、預覽圖 city-hall-<視角>.png

座標:X = 東、Y = 北、Z = 上,原點 = OSM 外框形心,地面 z = 0(docs/decisions/0013)。
沿長軸的座標 u、垂直的座標 v(+v = 正面，朝北北東)。
碰撞仍用外框擠出的量體(0013):川堂只是視覺上穿透，車子不能從底下開過去。
"""
import sys
import os
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from landmark_kit import box_uv  # noqa: E402
from common import (reset, mat, join, triangle_count, export_glb, render_previews,  # noqa: E402
                    load_footprint, min_area_rect, activate)

# ---- 參數(除總高外都是目視比例推論,landmarks-reference.md §4.2)----
FRONT_BEARING = 31.3  # 正面方位(府前廣場側)
BRIDGE_LEN = 75.0  # 中央橋樓長(川堂寬)
VOID_H = 14.0  # 川堂高(1–3 樓)
FLOOR_H = 4.3  # 樓層線間距(10 層)
FRAME_W, FRAME_H, FRAME_Z0 = 74.0, 30.0, 12.0  # 正面深色方框:寬、高、底邊高度
FRAME_BAR = 3.0  # 方框邊寬
FRAME_PROUD = 2.0  # 方框凸出立面
FRAME_RECESS = 3.0  # 框內玻璃內凹
LOUVER_W = 7.0  # 西段米色百葉帶寬

C = {  # landmarks-reference.md §4.4(推論色)
    'glass': '#556C8A',
    'panel': '#231D26',
    'sill': '#8093A5',
    'line': '#B5C0CB',
    'frame': '#2C2C32',
    'inner': '#334A5E',
    'louver': '#D9D2C3',
    'soffit': '#A9B1B8',  # 川堂天花板(推論)
}


class Frame:
    """長軸座標 u、正面座標 v(+v 指向 FRONT_BEARING)↔ 世界 (x, y)"""

    def __init__(self, cx, cy, ang):
        self.cx, self.cy = cx, cy
        fx, fy = math.sin(math.radians(FRONT_BEARING)), math.cos(math.radians(FRONT_BEARING))
        ax, ay = math.cos(ang), math.sin(ang)
        # +v = u 的左側;若左側不是正面就把 u 反向
        if -ay * fx + ax * fy < 0:
            ax, ay = -ax, -ay
        self.ax, self.ay = ax, ay

    def p(self, u, v, z):
        return (self.cx + u * self.ax - v * self.ay, self.cy + u * self.ay + v * self.ax, z)

    def west_sign(self):
        """u 往哪個方向是西:回傳 +1 或 -1"""
        return 1 if self.ax < 0 else -1


def build(footprint_path):
    rings, total_h = load_footprint(footprint_path, 'city-hall')
    cx, cy, ang, length, width = min_area_rect(rings[0])
    fr = Frame(cx, cy, ang)
    m = {k: mat(f'cityhall_{k}', v, roughness=0.35 if k in ('glass', 'inner') else 0.75) for k, v in C.items()}
    hl, hw = length / 2, width / 2
    bl = BRIDGE_LEN / 2
    parts = []

    # 依資料外框的長、短軸布置。屋頂設備與女兒牆同高，最高點維持原來 43.2 m。
    roof = total_h - 1.05

    def detail(name, u0, u1, v0, v1, z0, z1, color):
        parts.append(box_uv(name, fr, u0, u1, v0, v1, z0, z1, m[color]))

    for u0, u1 in ((-hl, -bl), (bl, hl)):
        # 深色層間帶和淺藍玻璃共用樓層邊界，避免用平行薄板覆在整面牆上造成遠景閃爍。
        for level in range(10):
            z0 = max(0.37, level * FLOOR_H)
            z1 = min(roof, (level + 1) * FLOOR_H)
            glass_top = z1 if level == 9 else z1 - 0.87
            detail('wing', u0, u1, -hw, hw, z0, glass_top, 'glass')
            if level < 9:
                detail('spandrel', u0, u1, -hw, hw, glass_top, z1, 'inner')
        detail('footing', u0, u1, -hw, hw, -2.8, 0.37, 'inner')
    # 橋樓拆成三段，形成有底、頂、側壁的實際內凹。橫線不應穿過整片玻璃，變成懸空的置物架。
    fw, fz0, fz1 = FRAME_W / 2 - FRAME_BAR, FRAME_Z0 + FRAME_BAR, FRAME_Z0 + FRAME_H - FRAME_BAR
    inset = hw - FRAME_RECESS
    detail('bridge', -bl, bl, -hw, inset - 0.5, VOID_H, roof, 'glass')
    detail('beam', -bl, bl, inset - 0.5, hw, VOID_H, fz0, 'inner')
    detail('lintel', -bl, bl, inset - 0.5, hw, fz1, roof, 'inner')
    for u0, u1 in ((-bl, -fw), (fw, bl)):
        detail('jamb', u0, u1, inset - 0.5, hw, fz0, fz1, 'inner')
    # docs/art/color-audit.md §4，從府前廣場面向建築時，畫面左側是遮光實板，右側是深色玻璃。
    detail('blind_panel', 0, fw, inset - 0.5, inset, fz0, fz1, 'panel')
    detail('vision_panel', -fw, 0, inset - 0.5, inset, fz0, fz1, 'inner')
    for k in range(1, 9):
        x = fw * k / 9
        detail('blind_joint', x - 0.05, x + 0.05, inset - 0.03, inset + 0.18, fz0, fz1, 'frame')
        detail('glass_joint', -x - 0.06, -x + 0.06, inset - 0.03, inset + 0.24, fz0, fz1, 'glass')
    for k in range(1, 6):
        z = fz0 + k * (fz1 - fz0) / 6
        detail('vision_rail', -fw, 0, inset - 0.08, inset + 0.31, z - 0.09, z + 0.09, 'sill')
    # 水平遮板暗縫讓實牆有分格，深度低於玻璃窗間的銀色線。
    for k in (1, 2):
        z = fz0 + k * (fz1 - fz0) / 3
        detail('blind_rail', 0, fw, inset - 0.08, inset + 0.19, z - 0.05, z + 0.05, 'frame')
    detail('soffit', -bl, bl, -hw, hw, VOID_H - 0.32, VOID_H, 'soffit')
    for k in range(-8, 9):
        detail('soffit_rib', k * 4 - 0.15, k * 4 + 0.15, -hw, hw, VOID_H - 0.58, VOID_H - 0.28, 'sill')

    # 川堂兩翼的帷幕柱網、層間暗帶、銀灰遮陽線及地面入口。後側面向府會園道。
    count = round((hl - bl) / 4.3)
    step = (hl - bl) / count
    for side in (-1, 1):
        for v in (-hw, hw):
            face = 1 if v > 0 else -1
            u0, u1 = sorted((side * bl, side * hl))
            for i in range(count + 1):
                x = side * (bl + i * step)
                width = 0.17 if i % 3 == 0 else 0.093
                detail('mullion', x - width, x + width, v - 0.24, v + 0.24, 0.35, roof, 'sill')
            for k in range(1, 10):
                z = k * FLOOR_H
                detail('sunshade', u0, u1, v - 0.41, v + 0.41, z - 0.18, z, 'line')
            x = side * (bl + 2.5 * step)
            detail('entry', x - 7.6, x + 7.6, v - 0.32, v + 0.32, 0.1, 3.9, 'inner')
            for d in (-6, -3, 0, 3, 6):
                detail('door_mullion', x + d - 0.11, x + d + 0.11, v - 0.46, v + 0.46, 0.1, 3.94, 'line')
            detail('entry_canopy', x - 8.3, x + 8.3, v - 2.23, v + 2.23, 3.85, 4.2, 'soffit')
            for dx in (-7.4, 7.4):
                p = v + face * 1.61
                detail('column', x + dx - 0.24, x + dx + 0.24, p - 0.24, p + 0.24, -0.65, 3.91, 'line')
        x = side * hl
        for i in range(1, 12):
            v = hw * (i / 6 - 1)
            detail('end_mullion', x - 0.13, x + 0.13, v - 0.1, v + 0.1, 0.35, roof, 'sill')
        for k in range(1, 10):
            z = k * FLOOR_H
            detail('end_sill', x - 0.16, x + 0.16, -hw, hw, z - 0.2, z, 'line')
        detail('coping', -hl, hl, side * hw - 0.33, side * hw + 0.33, total_h - 0.19, total_h, 'line')
        detail('parapet', -hl, hl, side * hw - 0.16, side * hw + 0.16, roof - 0.18, total_h - 0.19, 'sill')
        detail('end_parapet', x - 0.14, x + 0.14, -hw, hw, roof - 0.17, total_h, 'line')
        for d in (51, 82, 107):
            x = side * d
            detail('screen', x - 7, x + 7, -6.0, 6.0, roof, total_h - 0.08, 'soffit')
    for i in range(-8, 9):
        x = i * bl / 9
        detail('rear_mullion', x - 0.1, x + 0.1, -hw - 0.18, -hw + 0.1, VOID_H, roof, 'sill')
    for k in range(4, 10):
        z = k * FLOOR_H
        detail('rear_sill', -bl, bl, -hw - 0.24, -hw + 0.12, z - 0.18, z, 'line')

    # 方框四邊保留中空，框內的半幅玻璃可從斜角看出凹深。
    for u0, u1 in ((-FRAME_W / 2, -fw), (fw, FRAME_W / 2)):
        detail('portal_side', u0, u1, hw - 0.5, hw + FRAME_PROUD, fz0, fz1, 'frame')
    for z0, z1 in ((FRAME_Z0, fz0), (fz1, FRAME_Z0 + FRAME_H)):
        detail('portal_beam', -FRAME_W / 2, FRAME_W / 2, hw - 0.5, hw + FRAME_PROUD, z0, z1, 'frame')
    uw = fr.west_sign() * (bl + (hl - bl) * 0.55)
    detail('louver_back', uw - LOUVER_W / 2, uw + LOUVER_W / 2, hw, hw + 0.28, 0, roof, 'inner')
    for k in range(-5, 6):
        x = uw + k * LOUVER_W / 11
        detail('louver', x - 0.16, x + 0.16, hw + 0.25, hw + 0.93, 0, roof, 'louver')

    model = join(parts, 'city-hall')
    activate(model)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return model, fr


if __name__ == '__main__':
    out_dir, preview_dir, footprint_path = sys.argv[sys.argv.index('--') + 1:][:3]
    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(preview_dir, exist_ok=True)
    reset()
    model, fr = build(footprint_path)
    tris = triangle_count([model])
    export_glb(os.path.join(out_dir, 'city-hall.glb'), [model])
    ox, oy, _ = fr.p(0, 0, 0)
    fx, fy, _ = fr.p(0, 1, 0)
    front_az = math.degrees(math.atan2(fy - oy, fx - ox))
    render_previews(os.path.join(preview_dir, 'city-hall'), target=(0, 0, 18), distance=450, size=(1200, 800), views={
        'front': (front_az, 5),
        'front34': (front_az - 30, 12),
        'street': (front_az + 25, 1),
        'back': (front_az + 180, 5),
        'aerial': (front_az - 25, 45),
    })
    print(f"MODEL_OK city-hall tris={tris}")

# blender_l2_worker.py — L2 商品示意模型确定性生成器（sofa 首发）
# 用法: blender --background --python blender_l2_worker.py -- payload.json out_dir asset_key
import bpy
import bmesh
import json
import math
import mathutils
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blender_chair_variants import make_builders, build_variant

argv = sys.argv[sys.argv.index('--') + 1:]
payload_path, out_dir, asset_key = argv[0], argv[1], argv[2]
with open(payload_path, 'r', encoding='utf-8-sig') as fp:
    PAYLOAD = json.load(fp)
OVERALL = PAYLOAD['overall']
P = PAYLOAD['params']
W = max(0.2, OVERALL['widthMm'] / 1000.0)
D = max(0.2, OVERALL['depthMm'] / 1000.0)
H = max(0.2, OVERALL['heightMm'] / 1000.0)
os.makedirs(out_dir, exist_ok=True)

# ---------- reset ----------
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for datablocks in (bpy.data.materials, bpy.data.cameras, bpy.data.lights):
    for block in list(datablocks):
        datablocks.remove(block)


def mat(name, rgb, rough=0.9, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    m.diffuse_color = (*rgb, 1.0)
    return m


def palette_from_key(key):
    text = (key or '').lower()
    is_walnut = '胡桃' in text or 'walnut' in text
    is_oak = '橡木' in text or 'oak' in text
    is_white = '白' in text or 'white' in text
    is_blue = '蓝' in text or 'blue' in text
    desktop = (0.48, 0.31, 0.18) if is_walnut else (0.68, 0.49, 0.29) if is_oak else (0.78, 0.79, 0.78)
    body = (0.82, 0.82, 0.79) if is_white and (is_walnut or is_oak) else desktop
    if is_blue:
        body = (0.28, 0.42, 0.58)
    soft = tuple(min(1.0, c + 0.06) for c in body)
    return desktop, body, soft


DESK_COLOR, BODY_COLOR, SOFT_COLOR = palette_from_key(OVERALL.get('materialKey'))
MAT_MAIN = mat('body', BODY_COLOR, 0.82)
MAT_SOFT = mat('cushion', SOFT_COLOR, 0.9)
MAT_DESK = mat('desktop', DESK_COLOR, 0.68)
MAT_LEG = mat('leg', (0.22, 0.23, 0.24), 0.45, 0.65)
MAT_WHITE = mat('mask_white', (1, 1, 1), 1.0)


def rbox(name, sx, sy, sz, loc, material, bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = (sx / 2, sy / 2, sz / 2)
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0.003:
        mod = ob.modifiers.new('bevel', 'BEVEL')
        mod.width = min(bevel, min(sx, sy, sz) / 2.5)
        mod.segments = 3
    ob.data.materials.append(material)
    return ob


def cyl(name, radius, depth, loc, material, vertices=20):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, location=loc, vertices=vertices)
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.append(material)
    return ob


def cushion(name, sx, sy, sz, loc, material, tilt=0.0):
    ob = rbox(name, sx, sy, sz, loc, material, bevel=min(0.07, sz / 2.2))
    if tilt:
        ob.rotation_euler[0] = tilt
    return ob


def swept_prism(name, pts, half_w, z0, z1, material, bevel=0.03):
    heights = z1 if isinstance(z1, (list, tuple)) else [z1] * len(pts)
    verts, faces = [], []
    for i, (x, y) in enumerate(pts):
        if i == 0:
            tx, ty = pts[1][0] - x, pts[1][1] - y
        elif i == len(pts) - 1:
            tx, ty = x - pts[i - 1][0], y - pts[i - 1][1]
        else:
            tx, ty = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]
        length = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / length, tx / length
        verts += [(x + nx * half_w, y + ny * half_w, z0), (x - nx * half_w, y - ny * half_w, z0),
                  (x + nx * half_w, y + ny * half_w, heights[i]), (x - nx * half_w, y - ny * half_w, heights[i])]
    for i in range(len(pts) - 1):
        a, b = 4 * i, 4 * (i + 1)
        faces += [(a, b, b + 2, a + 2), (a + 1, a + 3, b + 3, b + 1), (a + 2, b + 2, b + 3, a + 3), (a, a + 1, b + 1, b)]
    faces.append((0, 2, 3, 1))
    e = 4 * (len(pts) - 1)
    faces.append((e, e + 1, e + 3, e + 2))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    if bevel > 0.003:
        mod = ob.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
    ob.data.materials.append(material)
    return ob


def frame(pts, i):
    x, y = pts[i]
    if i == 0:
        tx, ty = pts[1][0] - x, pts[1][1] - y
    elif i == len(pts) - 1:
        tx, ty = x - pts[i - 1][0], y - pts[i - 1][1]
    else:
        tx, ty = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]
    length = math.hypot(tx, ty) or 1.0
    tx, ty = tx / length, ty / length
    nx, ny = -ty, tx
    if ny < 0:
        nx, ny, tx, ty = -nx, -ny, -tx, -ty
    return (x, y), (tx, ty), (nx, ny)


def path_for_shape():
    curve = P.get('curve', 'straight')
    if curve == 'round':
        r = max(0.45, W / 2 - D / 2)
        n = max(24, int(2 * math.pi * r / 0.08))
        return [(r * math.sin(2 * math.pi * i / n), r * math.cos(2 * math.pi * i / n) - r + D / 2) for i in range(n)] + [(0, -r + D / 2)], True
    if curve == 'arc':
        r = max(0.8, W / 2 + D / 4)
        total = min(math.pi * 0.85, W / r)
        n = max(14, int(total * r / 0.08))
        return [(r * math.sin(total / 2 - (i / (n - 1)) * total), r * math.cos(total / 2 - (i / (n - 1)) * total) - r + D / 2) for i in range(n)], False
    if curve == 'wave':
        amp = min(D * 0.22, 0.24)
        n = max(18, int(W / 0.09))
        return [(-W / 2 + W * i / (n - 1), -math.sin((i / (n - 1)) * math.pi * 2) * amp) for i in range(n)], False
    return None, False


def build_leg(name, x, y, leg_h):
    style = P.get('leg', 'metal')
    if style == 'hidden':
        return
    if style == 'plinth':
        rbox(name + '_plinth', W * 0.94, D * 0.9, 0.05, (0, D * 0.02, 0.025), MAT_MAIN, 0.015)
        return
    if style == 'caster':
        ob = cyl(name, 0.024, max(0.04, leg_h), (x, y, max(0.04, leg_h) / 2), MAT_LEG, 14)
        ob.rotation_euler[0] = math.pi / 2
        return
    cyl(name, 0.028 if style == 'wood' else 0.02, leg_h, (x, y, leg_h / 2), MAT_LEG, 18)


def build_straight():
    seat_h = min(H * 0.9, P['seatHeightMm'] / 1000.0)
    seat_d = min(D, P['seatDepthMm'] / 1000.0)
    back_h = max(0.08, min(H - seat_h, P['backHeightMm'] / 1000.0))
    back_t = max(0.06, P['backThicknessMm'] / 1000.0)
    arm_style = P.get('armrest', 'low')
    arm_w = P.get('armWidthMm', 0) / 1000.0 if arm_style != 'none' else 0.0
    leg_h = 0.02 if P.get('leg') == 'plinth' else min(0.1, H * 0.12)
    if P.get('leg') == 'plinth':
        build_leg('plinth', 0, 0, 0.02)
    else:
        for sx in (-1, 1):
            for sy in (-1, 1):
                build_leg(f'leg{sx}{sy}', sx * (W / 2 - 0.08), sy * (D / 2 - 0.08), leg_h)
    rbox('base', W, D * 0.98, max(0.05, seat_h - leg_h), (0, 0, leg_h + max(0.05, seat_h - leg_h) / 2), MAT_MAIN, 0.05)
    cushion('back', W * 0.98, back_t, back_h, (0, D / 2 - back_t / 2 - 0.01, seat_h + back_h / 2), MAT_SOFT, tilt=math.radians(P.get('backAngleDeg', 0)))
    inner = W - arm_w * 2
    sections = max(1, int(P.get('sections', 3)))
    for i in range(sections):
        cw = inner / sections
        cushion(f'seat{i}', cw - 0.03, seat_d * 0.92, 0.14, (-inner / 2 + cw * (i + 0.5), -D * 0.04, seat_h + 0.07), MAT_SOFT)
    if arm_style != 'none':
        arm_h = {'low': H * 0.68 - seat_h, 'high': H * 0.9 - seat_h, 'wide': H * 0.72 - seat_h, 'integrated': H - seat_h - 0.04}[arm_style]
        for sx in (-1, 1):
            cushion(f'arm{sx}', arm_w, D * 0.98, max(0.05, arm_h), (sx * (W / 2 - arm_w / 2), 0, seat_h + max(0.05, arm_h) / 2), MAT_MAIN)


def desk_leg(name, x, y, leg_h):
    style = P.get('leg', 'metal')
    if style == 'hidden':
        return
    if style == 'panel':
        rbox(name, 0.03, min(0.5, D * 0.8), leg_h, (x, y, leg_h / 2), MAT_LEG, 0.006)
        return
    if style == 'caster':
        cyl(name + '_post', 0.018, leg_h * 0.8, (x, y, leg_h * 0.6), MAT_LEG, 12)
        wheel = cyl(name + '_wheel', 0.03, 0.02, (x, y, 0.03), MAT_LEG, 14)
        wheel.rotation_euler[1] = math.pi / 2
        return
    cyl(name, 0.028 if style == 'wood' else 0.022, leg_h, (x, y, leg_h / 2), MAT_LEG, 18)


def build_desk():
    screen_style = P.get('screen', 'none')
    screen_h = 0.0 if screen_style == 'none' else min(H * 0.6, P.get('screenHeightMm', 0) / 1000.0)
    desk_h = H
    t = min(max(0.018, P.get('topThicknessMm', 25) / 1000.0), desk_h * 0.2)
    leg_h = max(0.02, desk_h - t)
    inset = min(0.15, P.get('legInsetMm', 50) / 1000.0)
    shape = P.get('shape', 'straight')
    ww = P.get('wingWidthMm', 0) / 1000.0 if shape == 'L' else 0.0
    main_d = min(D, max(0.2, P.get('desktopDepthMm', D * 1000.0 - P.get('wingDepthMm', 0)) / 1000.0)) if shape == 'L' else D
    wd = D - main_d if shape == 'L' else 0.0
    side = -1 if P.get('wingSide', 'right') == 'left' else 1
    rbox('desktop', W, main_d, t, (0, -D / 2 + main_d / 2, desk_h - t / 2), MAT_DESK, 0.01)
    if shape == 'L' and ww > 0 and wd > 0:
        rbox('desktop_wing', ww, wd, t, (side * (W / 2 - ww / 2), D / 2 - wd / 2, desk_h - t / 2), MAT_DESK, 0.01)
    if P.get('leg') == 'plinth':
        base_h = min(0.08, leg_h * 0.15)
        rbox('leg_plinth', W * 0.82, main_d * 0.68, base_h, (0, -D / 2 + main_d / 2, base_h / 2), MAT_LEG, 0.006)
        support_h = max(0.05, leg_h - base_h)
        for sx in (-1, 1):
            rbox(f'leg_panel{sx}', 0.04, main_d * 0.68, support_h,
                 (sx * (W / 2 - inset), -D / 2 + main_d / 2, base_h + support_h / 2), MAT_LEG, 0.006)
    elif P.get('leg') == 'hidden':
        for sx in (-1, 1):
            rbox(f'leg_hidden{sx}', 0.04, main_d * 0.55, max(0.05, leg_h),
                 (sx * (W / 2 - inset * 2), -D / 2 + main_d / 2, leg_h / 2), MAT_LEG, 0.006)
    else:
        for sx in (-1, 1):
            desk_leg(f'leg_back{sx}', sx * (W / 2 - inset), -D / 2 + inset, leg_h)
            desk_leg(f'leg_front{sx}', sx * (W / 2 - inset), -D / 2 + main_d - inset, leg_h)
        if shape == 'L' and ww > 0 and wd > 0:
            desk_leg(f'leg_wing{side}', side * (W / 2 - inset), D / 2 - inset, leg_h)
            desk_leg(f'leg_wing_in{side}', side * (W / 2 - ww + inset), D / 2 - inset, leg_h)
    if P.get('modestyPanel'):
        panel_h = min(0.32, leg_h * 0.45)
        panel_top = desk_h - t
        rbox('modesty', W - inset * 2, 0.02, panel_h,
             (0, -D / 2 + main_d * 0.35, panel_top - panel_h / 2), MAT_DESK, 0.004)
    drawers = P.get('drawers', 'none')
    if drawers != 'none':
        pw = min(max(0.3, P.get('pedestalWidthMm', 0) / 1000.0), W * 0.5)
        pd = min(main_d * 0.8, 0.55)
        px = -side * (W / 2 - pw / 2 - inset) if shape == 'L' else (W / 2 - pw / 2 - inset)
        py = -D / 2 + pd / 2 + inset
        ph = max(0.1, leg_h - 0.04)
        rbox('pedestal', pw, pd, ph, (px, py, ph / 2), MAT_DESK, 0.008)
        rows = {'single': 1, 'double': 2, 'pedestal': 3}.get(drawers, 2)
        for i in range(rows):
            rbox(f'drawer{i}', pw * 0.9, 0.02, ph / rows * 0.72, (px, py + pd / 2 + 0.01, ph * (i + 0.5) / rows), MAT_SOFT, 0.004)
    if screen_style != 'none':
        depth_screen = max(0.2, main_d * 0.9)
        if screen_style in ('front', 'L'):
            rbox('screen_back', W, 0.03, screen_h, (0, -D / 2 + 0.015, desk_h + screen_h / 2), MAT_MAIN, 0.006)
        if screen_style in ('side', 'L'):
            for sx in (-1, 1):
                rbox(f'screen_side{sx}', 0.03, depth_screen, screen_h, (sx * (W / 2 - 0.015), -D / 2 + depth_screen / 2, desk_h + screen_h / 2), MAT_MAIN, 0.006)


def build_cabinet():
    front = P.get('front', 'doors')
    columns = max(1, min(6, int(P.get('columns', 1))))
    rows = max(1, min(8, int(P.get('rows', 1))))
    base_style = P.get('base', 'plinth')
    base_h = max(0.02 if base_style != 'none' else 0.0, P.get('baseHeightMm', 0) / 1000.0)
    panel = min(D * 0.12, max(0.012, P.get('panelThicknessMm', 18) / 1000.0))
    if base_style == 'plinth':
        rbox('cabinet_base_plinth', W * 0.94, D * 0.92, base_h, (0, 0, base_h / 2), MAT_MAIN, 0.006)
    elif base_style == 'legs':
        for sx in (-1, 1):
            for sy in (-1, 1):
                cyl('cabinet_base_leg', 0.022, base_h,
                    (sx * (W / 2 - 0.06), sy * (D / 2 - 0.06), base_h / 2), MAT_LEG, 16)

    body_h = H - base_h
    rbox('cabinet_body_left', panel, D, body_h, (-W / 2 + panel / 2, 0, base_h + body_h / 2), MAT_MAIN, 0.006)
    rbox('cabinet_body_right', panel, D, body_h, (W / 2 - panel / 2, 0, base_h + body_h / 2), MAT_MAIN, 0.006)
    rbox('cabinet_base_bottom', W - panel * 2, D, panel, (0, 0, base_h + panel / 2), MAT_MAIN, 0.005)
    rbox('cabinet_body_top', W, D, panel, (0, 0, H - panel / 2), MAT_MAIN, 0.006)
    rbox('cabinet_body_back', W - panel * 2, panel, body_h - panel * 2,
         (0, D / 2 - panel / 2, base_h + panel + (body_h - panel * 2) / 2), MAT_MAIN, 0.004)

    inner_w = W - panel * 2
    inner_h = body_h - panel * 2
    cell_w = inner_w / columns
    cell_h = inner_h / rows
    for col in range(1, columns):
        rbox('cabinet_body_partition', panel, D - panel, inner_h,
             (-W / 2 + panel + cell_w * col, -panel / 2, base_h + panel + inner_h / 2), MAT_MAIN, 0.004)
    for row in range(1, rows):
        rbox('cabinet_body_shelf', inner_w, D - panel, panel,
             (0, -panel / 2, base_h + panel + cell_h * row), MAT_MAIN, 0.004)

    for row in range(rows):
        for col in range(columns):
            is_open = front == 'open' or (front == 'mixed' and col >= math.ceil(columns / 2))
            if is_open:
                continue
            kind = 'drawer' if front == 'drawers' else 'door'
            name = f'cabinet_{kind}_{row}_{col}'
            x = -W / 2 + panel + cell_w * (col + 0.5)
            z = base_h + panel + cell_h * (row + 0.5)
            rbox(name, max(0.02, cell_w - 0.008), panel * 0.75, max(0.02, cell_h - 0.008),
                 (x, -D / 2 + panel * 0.375, z), MAT_MAIN, 0.004)
            if P.get('handle', True):
                rbox(name + '_handle', min(0.12, cell_w * 0.3), 0.018, 0.018,
                     (x, -D / 2 - 0.006, z), MAT_LEG, 0.003)


def build_table():
    shape = P.get('shape', 'rect')
    t = P['topThicknessMm'] / 1000.0
    inset = P['legInsetMm'] / 1000.0
    support = P.get('support', 'four')
    if shape == 'rect':
        rbox('desktop', W, D, t, (0, 0, H - t / 2), MAT_DESK, 0.012)
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.5, depth=t, location=(0, 0, H - t / 2))
        ob = bpy.context.active_object
        ob.name = 'desktop'
        rx, ry = W / 2, D / 2
        points = []
        for i in range(64):
            angle = i * math.tau / 64
            taper = 0.82 if shape == 'boat' and abs(math.sin(angle)) > 0.5 else 1.0
            points.append((rx * math.cos(angle) * taper, ry * math.sin(angle)))
        vertices = []
        for z in (-t / 2, t / 2):
            vertices.extend((x, y, z) for x, y in points)
        faces = [tuple(range(64)), tuple(range(64, 128))]
        faces.extend((i, (i + 1) % 64, (i + 1) % 64 + 64, i + 64) for i in range(64))
        mesh = bpy.data.meshes.new('desktop')
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        ob = bpy.data.objects.new('desktop', mesh)
        bpy.context.collection.objects.link(ob)
        ob.data.materials.append(MAT_DESK)
    if support == 'pedestal':
        cyl('leg_post', min(W, D) * 0.12, max(0.04, H - t), (0, 0, (H - t) / 2), MAT_LEG, 32)
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=min(W, D) * 0.28, depth=0.05, location=(0, 0, 0.025))
        ob = bpy.context.active_object
        ob.name = 'leg_base'
        ob.data.materials.append(MAT_LEG)
    else:
        for sx in (-1, 1):
            for sy in (-1, 1):
                x, y = sx * (W / 2 - inset), sy * (D / 2 - inset)
                if support == 'panel':
                    rbox('leg_panel', 0.05, D * 0.65, H - t, (x, 0, (H - t) / 2), MAT_LEG, 0.006)
                else:
                    cyl('leg', 0.025, H - t, (x, y, (H - t) / 2), MAT_LEG, 18)
        if W >= 1800:
            rbox('leg_crossbeam', W - inset * 2, 0.08, 0.08, (0, 0, (H - t) * 0.55), MAT_LEG, 0.004)


def build_counter():
    t = P['topThicknessMm'] / 1000.0
    fascia = P['fasciaHeightMm'] / 1000.0
    kick = P['kickHeightMm'] / 1000.0
    body_h = H - t
    rbox('counterBody', W, D * 0.85, body_h, (0, D * 0.075, body_h / 2), MAT_MAIN, 0.012)
    rbox('counterTop', W, D, t, (0, 0, H - t / 2), MAT_DESK, 0.012)
    rbox('counterFascia', W * 0.92, 0.04, fascia, (0, -D / 2 - 0.01, H - t - fascia / 2), MAT_DESK, 0.006)
    if kick > 0:
        rbox('counterKick', W * 0.88, D * 0.7, kick, (0, D * 0.08, kick / 2), MAT_LEG, 0.006)
    if P.get('shape') == 'L':
        ww = P['wingWidthMm'] / 1000.0
        side = -1 if P.get('wingSide') == 'left' else 1
        x = side * (W / 2 - ww / 2)
        rbox('counterBodyWing', ww, D * 0.6, body_h, (x, D * 0.45, body_h / 2), MAT_MAIN, 0.012)
        rbox('counterTopWing', ww, D * 0.6, t, (x, D * 0.45, H - t / 2), MAT_DESK, 0.012)
        rbox('counterFasciaWing', 0.04, D * 0.55, fascia, (x + side * ww / 2, D * 0.45, H - t - fascia / 2), MAT_DESK, 0.006)


def rod_between(name, start, end, radius, material, end_radius=None):
    direction = mathutils.Vector(end) - mathutils.Vector(start)
    midpoint = (mathutils.Vector(start) + mathutils.Vector(end)) / 2
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=radius, radius2=radius if end_radius is None else end_radius,
                                   depth=direction.length, location=midpoint)
    ob = bpy.context.active_object
    ob.name = name
    ob.rotation_euler = direction.to_track_quat('Z', 'Y').to_euler()
    ob.data.materials.append(material)
    return ob


def curved_chair_back(width, height, thickness, curve, angle, bottom_z, seat_depth):
    verts, faces = [], []
    columns, rows = 24, 12
    stride = columns + 1
    for side in (-1, 1):
        for row in range(rows + 1):
            v = row / rows
            for column in range(columns + 1):
                u = column / columns * 2 - 1
                x = u * width / 2 * (0.92 + 0.08 * v)
                z = bottom_z + height * v
                y = seat_depth * 0.38 + curve * (1 - u * u) - math.tan(math.radians(angle)) * height * v
                verts.append((x, y + side * thickness / 2, z))
    offset = (rows + 1) * stride
    for row in range(rows):
        for column in range(columns):
            a = row * stride + column
            b, c, d = a + 1, a + stride, a + stride + 1
            faces.extend([(a, c, d, b), (a + offset, b + offset, d + offset, c + offset)])
    boundary = list(range(columns + 1))
    boundary += [row * stride + columns for row in range(1, rows + 1)]
    boundary += [rows * stride + column for column in range(columns - 1, -1, -1)]
    boundary += [row * stride for row in range(rows - 1, 0, -1)]
    for i, a in enumerate(boundary):
        b = boundary[(i + 1) % len(boundary)]
        faces.append((a, b, b + offset, a + offset))
    mesh = bpy.data.meshes.new('back')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    ob = bpy.data.objects.new('back', mesh)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(MAT_SOFT)
    bevel = ob.modifiers.new('upholstery_edges', 'BEVEL')
    bevel.width = min(0.018, thickness * 0.22)
    bevel.segments = 3
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return ob


def build_lounge_chair(seat_h, seat_d, back_h, back_t, arm_w):
    radius = P['legRadiusMm'] / 1000.0
    seat_t = P['seatThicknessMm'] / 1000.0
    corner = P['seatCornerMm'] / 1000.0
    seat_w = W * 0.82
    cushion('seat', seat_w, seat_d, seat_t, (0, -D * 0.04, seat_h - seat_t / 2), MAT_SOFT)
    bevel = bpy.data.objects['seat'].modifiers[0]
    bevel.width = min(corner, seat_t * 0.48)
    bevel.segments = 5
    curved_chair_back(W * 0.76, back_h, back_t, P['backCurveMm'] / 1000.0, P['backAngleDeg'], seat_h, seat_d)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x = sx * seat_w * 0.42
            y = sy * seat_d * 0.34
            rod_between('leg', (x * 1.1, y * 1.1, 0.02), (x, y, seat_h - seat_t * 0.6), radius * 0.65, MAT_LEG, radius)
        if P.get('armStyle') == 'integrated':
            x = sx * (W / 2 - arm_w / 2)
            z = seat_h + min(0.24, H - seat_h - 0.12)
            rod_between('arm_front', (sx * seat_w * 0.42, -seat_d * 0.34, seat_h - seat_t * 0.7), (x, -seat_d * 0.38, z), radius * 0.75, MAT_LEG, radius * 0.65)
            rod_between('arm_rear', (sx * seat_w * 0.42, seat_d * 0.34, seat_h - seat_t * 0.7), (x, seat_d * 0.38, z), radius * 0.75, MAT_LEG, radius * 0.65)
            swept_prism('arm', [(x, -seat_d * 0.42), (x, -seat_d * 0.12), (x, seat_d * 0.4)], 0.018, z, z + 0.035, MAT_MAIN, 0.012)
        elif arm_w > 0:
            x = sx * (W / 2 - arm_w / 2)
            cushion('arm', arm_w, seat_d * 0.72, 0.055, (x, 0, seat_h + 0.22), MAT_SOFT)
    rbox('seat_frame', seat_w * 0.92, seat_d * 0.86, 0.055, (0, -D * 0.04, seat_h - seat_t - 0.025), MAT_MAIN, 0.014)


def build_chair():
    seat_h = P['seatHeightMm'] / 1000.0
    seat_d = P['seatDepthMm'] / 1000.0
    back_h = P['backHeightMm'] / 1000.0
    back_t = P['backThicknessMm'] / 1000.0
    arm_w = P['armWidthMm'] / 1000.0 if P.get('armrest', True) else 0.0
    leg = P.get('leg', 'four')
    if P.get('chairStyle') in ('nordic', 'round-arm', 'cantilever', 'side-chair'):
        build_variant(make_builders(bpy, W, D, H, P, rbox, cushion, curved_chair_back, rod_between, swept_prism, MAT_MAIN, MAT_SOFT, MAT_LEG), P)
        return
    if P.get('frameStyle') == 'lounge':
        build_lounge_chair(seat_h, seat_d, back_h, back_t, arm_w)
        return
    cushion('seat', W * 0.86, seat_d, P.get('seatThicknessMm', 120) / 1000.0, (0, -D * 0.03, seat_h - P.get('seatThicknessMm', 120) / 2000.0), MAT_SOFT)
    cushion('back', W * 0.86, back_t, back_h, (0, D / 2 - back_t / 2 - 0.015, seat_h + back_h / 2), MAT_SOFT)
    if leg == 'five-star':
        cyl('leg_post', 0.028, max(0.06, seat_h - 0.18), (0, 0, (seat_h - 0.18) / 2 + 0.06), MAT_LEG, 18)
        radius = W * 0.38
        for i in range(5):
            angle = i * math.tau / 5 + math.pi / 10
            x, y = radius * math.cos(angle), radius * math.sin(angle)
            ob = rbox('leg_spoke', radius, 0.045, 0.055, (x / 2, y / 2, 0.055), MAT_LEG, 0.004)
            ob.rotation_euler[2] = angle
            cyl('leg_caster', 0.025, 0.045, (x, y, 0.025), MAT_LEG, 14)
    elif leg == 'panel':
        for sx in (-1, 1):
            rbox('leg_panel', 0.05, seat_d * 0.9, seat_h - 0.12, (sx * W * 0.36, 0, (seat_h - 0.12) / 2), MAT_LEG, 0.006)
    else:
        for sx in (-1, 1):
            for sy in (-1, 1):
                cyl('leg', 0.022, max(0.06, seat_h - 0.12), (sx * W * 0.34, sy * seat_d * 0.34, (seat_h - 0.12) / 2), MAT_LEG, 18)
    if arm_w > 0:
        arm_h = min(H - seat_h - 0.12, 0.26)
        for sx in (-1, 1):
            x = sx * (W / 2 - arm_w / 2)
            rbox('arm_post', 0.035, 0.04, arm_h, (x, -seat_d * 0.12, seat_h + arm_h / 2), MAT_LEG, 0.004)
            cushion('arm', arm_w, seat_d * 0.72, 0.065, (x, 0, seat_h + arm_h), MAT_SOFT)


def build_curved(pts, closed):
    seat_h = min(H * 0.9, P['seatHeightMm'] / 1000.0)
    back_h = max(0.08, min(H - seat_h, P['backHeightMm'] / 1000.0))
    back_t = max(0.06, P['backThicknessMm'] / 1000.0)
    depth = D * 0.98
    leg_h = 0.02 if P.get('leg') == 'plinth' else min(0.1, H * 0.12)
    if P.get('leg') == 'plinth':
        swept_prism('plinth', pts, depth / 2 * 0.96, 0, 0.05, MAT_MAIN, 0.015)
    else:
        step = max(1, len(pts) // 8)
        for i in range(0, len(pts), step):
            (x, y), _, (nx, ny) = frame(pts, i)
            for s in (-1, 1):
                build_leg('leg', x + nx * s * (depth / 2 - 0.07), y + ny * s * (depth / 2 - 0.07), leg_h)
    swept_prism('base', pts, depth / 2, leg_h, seat_h, MAT_MAIN, 0.05)
    back_pts = []
    for i in range(len(pts)):
        (x, y), _, (nx, ny) = frame(pts, i)
        back_pts.append((x + nx * (depth / 2 - back_t / 2), y + ny * (depth / 2 - back_t / 2)))
    swept_prism('back', back_pts, back_t / 2, seat_h, seat_h + back_h, MAT_SOFT, 0.05)
    total = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
    sections = max(1, int(P.get('sections', max(1, round(total / 0.65)))))
    per = total / sections
    acc = 0.0
    ci = 0
    for i in range(len(pts) - 1):
        seg = math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
        while acc + seg >= per * (ci + 0.5) and ci < sections:
            t = (per * (ci + 0.5) - acc) / seg
            x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t
            y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t
            ob = cushion(f'seat{ci}', min(per, 0.72) - 0.02, depth * 0.66, 0.14, (x, y, seat_h + 0.07), MAT_SOFT)
            ob.rotation_euler[2] = math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0])
            ci += 1
        acc += seg
    if P.get('armrest', 'low') != 'none' and not closed:
        arm_w = P.get('armWidthMm', 0) / 1000.0
        arm_h = H * 0.72 - seat_h
        for i, name in ((0, 'L'), (len(pts) - 1, 'R')):
            (x, y), (tx, ty), _ = frame(pts, i)
            ob = cushion(f'arm{name}', arm_w, depth, max(0.05, arm_h), (x, y, seat_h + max(0.05, arm_h) / 2), MAT_MAIN)
            ob.rotation_euler[2] = math.atan2(ty, tx)


FAMILY = P.get('family', 'sofa')

def expected_height():
    if FAMILY != 'desk' or P.get('screen', 'none') == 'none':
        return H
    # 业务高度是桌面高度，屏风另计，不挤占桌面。
    return H + min(H * 0.6, P.get('screenHeightMm', 0) / 1000.0)

path, closed = (None, False)
if FAMILY == 'desk':
    build_desk()
elif FAMILY == 'cabinet':
    build_cabinet()
elif FAMILY in ('conference-table', 'coffee-table'):
    build_table()
elif FAMILY == 'counter':
    build_counter()
elif FAMILY == 'chair':
    build_chair()
else:
    path, closed = path_for_shape()
    if path:
        build_curved(path, closed)
    else:
        build_straight()

# 旋转靠背等部件会改变轴对齐包围盒；导出前统一归一到商品 w/d/h、XY 中心和地面，避免视觉细节破坏业务尺寸。
bpy.context.view_layer.update()
normalize_deps = bpy.context.evaluated_depsgraph_get()
normalize_min = [1e9] * 3
normalize_max = [-1e9] * 3
for ob in bpy.data.objects:
    if ob.type != 'MESH':
        continue
    ev = ob.evaluated_get(normalize_deps)
    mesh = ev.to_mesh()
    for vertex in mesh.vertices:
        co = ev.matrix_world @ vertex.co
        for axis in range(3):
            normalize_min[axis] = min(normalize_min[axis], co[axis])
            normalize_max[axis] = max(normalize_max[axis], co[axis])
    ev.to_mesh_clear()
spans = [normalize_max[i] - normalize_min[i] for i in range(3)]
if all(span > 0 for span in spans):
    center_x = (normalize_min[0] + normalize_max[0]) / 2
    center_y = (normalize_min[1] + normalize_max[1]) / 2
    normalization = (mathutils.Matrix.Diagonal((W / spans[0], D / spans[1], expected_height() / spans[2], 1.0))
                     @ mathutils.Matrix.Translation((-center_x, -center_y, -normalize_min[2])))
    for ob in list(bpy.data.objects):
        if ob.type != 'MESH':
            continue
        ev = ob.evaluated_get(normalize_deps)
        evaluated_mesh = bpy.data.meshes.new_from_object(ev)
        original_world = ev.matrix_world.copy()
        ob.modifiers.clear()
        ob.data = evaluated_mesh
        ob.matrix_world = mathutils.Matrix.Identity(4)
        for vertex in ob.data.vertices:
            vertex.co = normalization @ (original_world @ vertex.co)
    bpy.context.view_layer.update()

# ---------- evaluate QC ----------
deps = bpy.context.evaluated_depsgraph_get()
min_v = [1e9] * 3
max_v = [-1e9] * 3
triangles = 0
open_edges = 0
nonmanifold = 0
parts = {'seat': False, 'back': False, 'support': False, 'desktop': False, 'leg': False, 'legs': False,
         'cabinetBody': False, 'cabinetFront': False, 'cabinetBase': False, 'counterBody': False, 'counterTop': False, 'counterFascia': False}
for ob in bpy.data.objects:
    if ob.type != 'MESH':
        continue
    lname = ob.name.lower()
    if lname.startswith('counterbody'):
        parts['counterBody'] = True
    if lname.startswith('countertop'):
        parts['counterTop'] = True
    if lname.startswith('counterfascia'):
        parts['counterFascia'] = True
    if lname.startswith('cabinet_body'):
        parts['cabinetBody'] = True
    if lname.startswith('cabinet_door') or lname.startswith('cabinet_drawer'):
        parts['cabinetFront'] = True
    if lname.startswith('cabinet_base'):
        parts['cabinetBase'] = True
    if 'seat' in lname or 'cushion' in lname:
        parts['seat'] = True
    if 'back' in lname:
        parts['back'] = True
    if 'desktop' in lname:
        parts['desktop'] = True
    if 'leg' in lname or 'plinth' in lname or 'panel' in lname:
        parts['leg'] = True
        parts['legs'] = True
    if 'leg' in lname or 'plinth' in lname or 'base' in lname or 'pedestal' in lname or 'modesty' in lname or 'screen' in lname or 'drawer' in lname:
        parts['support'] = True
    ev = ob.evaluated_get(deps)
    mesh = ev.to_mesh()
    mesh.calc_loop_triangles()
    triangles += len(mesh.loop_triangles)
    for v in mesh.vertices:
        co = ev.matrix_world @ v.co
        for i in range(3):
            min_v[i] = min(min_v[i], co[i])
            max_v[i] = max(max_v[i], co[i])
    bm = bmesh.new()
    bm.from_mesh(mesh)
    open_edges += sum(1 for e in bm.edges if not e.is_manifold)
    nonmanifold += sum(1 for e in bm.edges if len(e.link_faces) > 2)
    bm.free()
    ev.to_mesh_clear()

measured = [max_v[i] - min_v[i] for i in range(3)]
target = [W, D, expected_height()]
bbox_ratio = max(abs(measured[i] - target[i]) / target[i] for i in range(3))
footprint_error_mm = max(abs(measured[0] - target[0]), abs(measured[1] - target[1])) * 1000.0
qc = {
    'measuredSizeMm': {'widthMm': measured[0] * 1000.0, 'depthMm': measured[1] * 1000.0, 'heightMm': measured[2] * 1000.0},
    'bboxErrorRatio': bbox_ratio,
    'footprintErrorMm': footprint_error_mm,
    'partsPresent': parts,
    'manifold': open_edges == 0 and nonmanifold == 0,
    'triangles': triangles,
}

if FAMILY == 'chair' and P.get('frameStyle') == 'lounge':
    back = bpy.data.objects.get('back')
    back_vertices = [vertex.co for vertex in back.data.vertices]
    if P.get('backAngleDeg', 0) < 0:
        bottom_z = min(vertex.z for vertex in back_vertices)
        top_z = max(vertex.z for vertex in back_vertices)
        bottom_y = sum(vertex.y for vertex in back_vertices if vertex.z <= bottom_z + 0.001) / sum(1 for vertex in back_vertices if vertex.z <= bottom_z + 0.001)
        top_y = sum(vertex.y for vertex in back_vertices if vertex.z >= top_z - 0.001) / sum(1 for vertex in back_vertices if vertex.z >= top_z - 0.001)
        assert top_y > bottom_y, f'靠背后仰方向错误：顶部 {top_y:.4f} 必须比底部 {bottom_y:.4f} 更靠后'
    if P.get('backCurveMm', 0) > 0:
        middle_y = sum(vertex.y for vertex in back_vertices if abs(vertex.x) < 0.001) / sum(1 for vertex in back_vertices if abs(vertex.x) < 0.001)
        edge_y = sum(vertex.y for vertex in back_vertices if abs(vertex.x) > W * 0.35) / sum(1 for vertex in back_vertices if abs(vertex.x) > W * 0.35)
        assert middle_y > edge_y, f'靠背凹凸方向错误：中部 {middle_y:.4f} 应向椅后凸起，人体侧形成凹面'

# ---------- cameras / render ----------
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'MATERIAL'
scene.render.resolution_x = 512
scene.render.resolution_y = 512
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = True

center = [(min_v[i] + max_v[i]) / 2 for i in range(3)]
dim = max(measured[0], measured[1], measured[2], 0.4)


def add_cam(name, location):
    data = bpy.data.cameras.new(name)
    cam = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(cam)
    cam.location = location
    direction = mathutils.Vector(center) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return cam


def render_to(path, cam):
    scene.camera = cam
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


dist = dim * 2.4
cams = {
    '3q': add_cam('cam3q', (center[0] + dist * 0.75, center[1] - dist * 0.75, center[2] + dist * 0.55)),
    'front': add_cam('camfront', (center[0], center[1] - dist, center[2] + dim * 0.08)),
    'side': add_cam('camside', (center[0] + dist, center[1], center[2] + dim * 0.08)),
    'top': add_cam('camtop', (center[0], center[1], center[2] + dist * 1.2)),
}
KEEP_PREVIEWS = os.environ.get('L2_KEEP_PREVIEWS', '1') != '0'
if KEEP_PREVIEWS:
    render_to(os.path.join(out_dir, f'{asset_key}_3q.png'), cams['3q'])
    render_to(os.path.join(out_dir, f'{asset_key}_front.png'), cams['front'])
    render_to(os.path.join(out_dir, f'{asset_key}_side.png'), cams['side'])
    render_to(os.path.join(out_dir, f'{asset_key}_top.png'), cams['top'])

# top masks for silhouette IoU: 正交俯视，避免透视相机因高度不同产生比例差
mask_data = bpy.data.cameras.new('mask_cam')
mask_data.type = 'ORTHO'
mask_data.ortho_scale = max(W, D) * 1.15
mask_cam = bpy.data.objects.new('mask_cam', mask_data)
bpy.context.collection.objects.link(mask_cam)
mask_cam.location = (center[0], center[1], max_v[2] + 2.0)
mask_model = os.path.join(out_dir, f'{asset_key}_mask_model.png')
render_to(mask_model, mask_cam)

# expected outline: same业务俯视轮廓（矩形或曲面扫掠路径），用于校验渲染/轮廓管线，不作为商品照片相似度。
def outline_points():
    if FAMILY in ('conference-table', 'coffee-table') and P.get('shape') in ('round', 'oval', 'boat'):
        rx, ry = W / 2, D / 2
        return [(rx * math.cos(i * math.tau / 64) * (0.82 if P.get('shape') == 'boat' and abs(math.sin(i * math.tau / 64)) > 0.5 else 1.0), ry * math.sin(i * math.tau / 64)) for i in range(64)]
    if FAMILY == 'desk' and P.get('shape') == 'L':
        ww = min(W, max(0.3, P.get('wingWidthMm', 0) / 1000.0))
        main_d = min(D, max(0.2, P.get('desktopDepthMm', D * 1000.0 - P.get('wingDepthMm', 0)) / 1000.0))
        wd = D - main_d
        # 缺口宽度是 W - ww：侧翼在右时缺口在左，侧翼在左时缺口在右。
        if P.get('wingSide', 'right') == 'left':
            return [(-W / 2, -D / 2), (W / 2, -D / 2), (W / 2, D / 2 - wd),
                    (-W / 2 + ww, D / 2 - wd), (-W / 2 + ww, D / 2), (-W / 2, D / 2)]
        return [(-W / 2, -D / 2), (W / 2, -D / 2), (W / 2, D / 2),
                (W / 2 - ww, D / 2), (W / 2 - ww, D / 2 - wd), (-W / 2, D / 2 - wd)]
    if not path:
        return [(-W / 2, -D / 2), (W / 2, -D / 2), (W / 2, D / 2), (-W / 2, D / 2)]
    left, right = [], []
    for i in range(len(path)):
        (x, y), _, (nx, ny) = frame(path, i)
        left.append((x + nx * D / 2, y + ny * D / 2))
        right.append((x - nx * D / 2, y - ny * D / 2))
    return left + list(reversed(right))

pts2d = outline_points()
verts = [(x, y, 0.01) for (x, y) in pts2d]
mesh = bpy.data.meshes.new('expected_mask')
mesh.from_pydata(verts, [], [tuple(range(len(verts)))])
mesh.update()
expected = bpy.data.objects.new('expected_mask', mesh)
bpy.context.collection.objects.link(expected)
expected.data.materials.append(MAT_WHITE)
# hide model, render expected mask
for ob in bpy.data.objects:
    if ob.type == 'MESH' and ob != expected:
        ob.hide_render = True
mask_expected = os.path.join(out_dir, f'{asset_key}_mask_expected.png')
render_to(mask_expected, mask_cam)
for ob in bpy.data.objects:
    if ob.type == 'MESH':
        ob.hide_render = False
bpy.data.objects.remove(expected, do_unlink=True)


def alpha_mask(path):
    img = bpy.data.images.load(path)
    pixels = list(img.pixels)
    return [1 if pixels[i + 3] > 0.5 else 0 for i in range(0, len(pixels), 4)]


def iou(a_path, b_path):
    a, b = alpha_mask(a_path), alpha_mask(b_path)
    inter = sum(1 for x, y in zip(a, b) if x and y)
    union = sum(1 for x, y in zip(a, b) if x or y)
    return inter / union if union else 0.0


qc['silhouetteIouTop'] = iou(mask_model, mask_expected)
# 当前只验证俯视管线一致性；front/side 与商品照片相似度必须走独立视觉审核，不能复制 top 冒充。
# 掩码只用于本次 IoU 计算，不留在产物目录里。
for mask_path in (mask_model, mask_expected):
    try:
        os.remove(mask_path)
    except OSError:
        pass

for cam in list(cams.values()) + [mask_cam]:
    bpy.data.objects.remove(cam, do_unlink=True)
# 白模场景使用毫米；Blender/glTF 默认把 1 单位当 1 米，这里导出前统一放 1000 倍。
scale_mm = mathutils.Matrix.Scale(1000.0, 4)
for ob in bpy.data.objects:
    if ob.parent is None:
        ob.matrix_world = scale_mm @ ob.matrix_world
bpy.ops.object.select_all(action='SELECT')
glb_path = os.path.join(out_dir, f'{asset_key}.glb')
bpy.ops.export_scene.gltf(filepath=glb_path, export_format='GLB', export_apply=True, export_yup=True)
with open(os.path.join(out_dir, f'{asset_key}_qc.json'), 'w', encoding='utf-8') as fp:
    json.dump(qc, fp, ensure_ascii=False, indent=1)
print('L2_WORKER_OK ' + json.dumps({'glb': glb_path, 'qc': qc}, ensure_ascii=False))

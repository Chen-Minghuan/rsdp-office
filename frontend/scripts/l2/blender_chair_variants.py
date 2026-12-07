"""Controlled chair variants for the L2 Blender worker (metres, floor-centred)."""
import math
import bpy
import bmesh


def build_variant(ctx, p):
    seat_w = ctx['W'] * 0.82
    ctx['seat'](seat_w, ctx['seatD'], ctx['seatH'], ctx['seatT'])
    ctx['legs'](seat_w, ctx['seatD'], ctx['seatH'], ctx['seatT'])
    ctx['back'](seat_w, ctx['seatD'], ctx['seatH'], ctx['backH'])
    ctx['arms'](seat_w, ctx['seatD'], ctx['seatH'], ctx['backH'])
    ctx['stretchers'](seat_w, ctx['seatD'], ctx['seatH'])


def tube(name, points, radius, material):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.resolution_u = 12
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    curve.resolution_u = 12
    curve.use_fill_caps = True
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for point, co in zip(spline.points, points):
        point.co = (*co, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.active_object
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0001)
    bmesh.ops.holes_fill(bm, edges=[edge for edge in bm.edges if edge.is_boundary], sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def make_builders(bpy, W, D, H, P, rbox, cushion, curved_back, rod, prism, mat_main, mat_soft, mat_leg):
    def rounded_cube(name, sx, sy, sz, loc, material, edge=0.02):
        ob = rbox(name, sx, sy, sz, loc, material, edge)
        if ob.modifiers:
            ob.modifiers[0].segments = 4
        return ob

    def seat(w, d, height, thickness):
        shape = P.get('seatShape', 'rect')
        if shape == 'round':
            bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=w / 2, depth=thickness, location=(0, 0, height - thickness / 2))
            ob = bpy.context.active_object
            ob.name = 'seat'
            ob.scale.y = d / w
            ob.data.materials.append(mat_soft)
            return
        depth = d * (0.92 if shape == 'tapered' else 1)
        cushion('seat', w, depth, thickness, (0, -D * 0.04, height - thickness / 2), mat_soft)
        if P.get('seatCushion') == 'none':
            ob = bpy.data.objects['seat']
            ob.data.materials.clear()
            ob.data.materials.append(mat_main)

    def legs(w, d, height, thickness):
        radius = P['legRadiusMm'] / 1000
        splay = math.tan(math.radians(P.get('legSplayDeg', 0))) * height
        if P.get('legStyle') == 'cantilever':
            curve = P.get('legCurveMm', 60) / 1000
            for sx in (-1, 1):
                x = sx * w * 0.4
                path = [(x, -d * 0.38, 0.035), (x, d * 0.32, 0.035),
                        (x, d * 0.32 + curve * 0.15, height * 0.55),
                        (x, d * 0.24, height - thickness)]
                for i in range(len(path) - 1):
                    rod('leg', path[i], path[i + 1], radius, mat_leg)
            return
        for sx in (-1, 1):
            for sy in (-1, 1):
                x, y = sx * w * 0.4, sy * d * 0.34
                rod('leg', (x + sx * splay, y + sy * splay, 0.02),
                    (x, y, height - thickness * 0.6), radius * P.get('legTaperRatio', 0.65), mat_leg, radius)

    def back(w, d, height, back_h):
        style = P.get('backStyle', 'panel')
        top = P.get('backTopStyle', 'flat')
        y = d * 0.38
        if style == 'ring':
            points = []
            for i in range(25):
                t = i / 24
                x = (t * 2 - 1) * W * 0.43
                z = height + back_h * (0.65 + 0.35 * math.sin(math.pi * t))
                points.append((x, y, z))
            tube('back', points, min(0.025, P['backThicknessMm'] / 2000), mat_main)
            for sx in (-1, 1):
                tube('back', [(sx * w * 0.4, y, height), (sx * W * 0.43, y, height + back_h * 0.65)], 0.018, mat_main)
            return
        if style in ('slat', 'open'):
            count = P.get('backSlatCount', 3)
            for i in range(count):
                x = (i - (count - 1) / 2) * w * 0.68 / max(1, count - 1)
                rod('back', (x, y, height), (x, y + back_h * 0.12, height + back_h * 0.9), 0.022, mat_main)
            rod('back', (-w * 0.42, y + back_h * 0.12, height + back_h * 0.9),
                (w * 0.42, y + back_h * 0.12, height + back_h * 0.9), 0.025, mat_main)
            return
        curve = P['backCurveMm'] / 1000
        ob = curved_back(w * 0.88, back_h, P['backThicknessMm'] / 1000, curve, P['backAngleDeg'], height, d)
        if style == 'split':
            ob.name = 'back_lower'
            cushion('back', w * 0.82, P['backThicknessMm'] / 1000, back_h * 0.42,
                    (0, y + back_h * 0.1, height + back_h * 0.7), mat_soft)
        if top == 'arch':
            ob.scale.z = 0.92

    def arms(w, d, height, back_h):
        if not P.get('armrest', True):
            return
        style = P.get('armStyle', 'separate')
        xw = W * 0.43
        z = height + min(P.get('armHeightMm', 230) / 1000, back_h * 0.65)
        radius = min(0.025, max(0.012, P.get('armWidthMm', 60) / 2000))
        if style == 'ring':
            for sx in (-1, 1):
                points = [(sx * w * 0.4, -d * 0.35, height - 0.03),
                          (sx * xw, -d * 0.35, z),
                          (sx * W * 0.44, -d * 0.1, z + 0.015),
                          (sx * W * 0.43, d * 0.38, height + back_h * 0.65)]
                tube('arm', points, radius, mat_main)
            return
        for sx in (-1, 1):
            x = sx * xw
            rod('arm_front', (sx * w * 0.4, -d * 0.32, height - 0.02), (x, -d * 0.35, z), radius * 0.65, mat_leg)
            rod('arm_rear', (sx * w * 0.4, d * 0.32, height - 0.02), (x, d * 0.38, z), radius * 0.65, mat_leg)
            prism('arm', [(x, -d * 0.38), (x, 0), (x, d * 0.4)], radius, z, z + radius * 1.2, mat_main, radius * 0.5)

    def stretchers(w, d, height):
        style = P.get('stretcherStyle', 'none')
        if style == 'none':
            return
        z = height * 0.35
        for sx in (-1, 1):
            rod('leg_stretcher', (sx * w * 0.4, -d * 0.32, z), (sx * w * 0.4, d * 0.32, z), 0.018, mat_leg)
        if style in ('cross', 'ring'):
            rod('leg_stretcher', (-w * 0.4, 0, z), (w * 0.4, 0, z), 0.018, mat_leg)

    return {'seat': seat, 'legs': legs, 'back': back, 'arms': arms, 'stretchers': stretchers,
            'W': W, 'seatD': P['seatDepthMm'] / 1000, 'seatH': P['seatHeightMm'] / 1000,
            'seatT': P['seatThicknessMm'] / 1000, 'backH': P['backHeightMm'] / 1000}

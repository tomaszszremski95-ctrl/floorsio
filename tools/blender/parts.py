# Miękkie i obłe części mebli (poduchy z symulacji tkaniny, kołdra, skorupy krzeseł, ceramika, liście).
# blender -b -P tools/blender/parts.py  → src/assets/parts.bin + parts.json (pozycje int16, trójkąty uint16)
# Układ w aplikacji: x = szerokość, y = góra, z = przód; każda część jest w sześcianie [-0,5..0,5]³ (skalę nadaje kod).
import bpy, bmesh, numpy as np, os, json, math, sys
from mathutils import Vector, noise as mn
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
parts = {}

def obj(name, me):
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
def active(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def grid(nx, ny, fn, wrap=False):
    """siatka punktów fn(u,v) (0..1) → siatka czworokątów"""
    vs = [fn(i / nx, j / ny) for j in range(ny + 1) for i in range(nx + (0 if wrap else 1))]
    w = nx if wrap else nx + 1
    fs = [(j * w + i, j * w + (i + 1) % w, (j + 1) * w + (i + 1) % w, (j + 1) * w + i) for j in range(ny) for i in range(nx)]
    me = bpy.data.meshes.new('g'); me.from_pydata(vs, [], fs); me.update(); return me
def evaluated(o):
    dg = bpy.context.evaluated_depsgraph_get(); return bpy.data.meshes.new_from_object(o.evaluated_get(dg))
def keep(name, o, tris, norm=True):
    """scala do limitu trójkątów, normalizuje do [-.5,.5]³ i zapamiętuje (Blender z-góra → aplikacja y-góra)"""
    me = evaluated(o); q = obj(name, me)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    n = len(bm.faces); bm.to_mesh(me); bm.free()
    if n > tris:
        m = q.modifiers.new('d', 'DECIMATE'); m.ratio = tris / n
        me = evaluated(q)
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    v = np.array([p.co[:] for p in me.vertices]); f = np.array([p.vertices[:] for p in me.polygons], dtype=np.uint16)
    v = v[:, [0, 2, 1]] * [1, 1, -1]
    lo, hi = v.min(0), v.max(0); size = hi - lo
    parts[name] = ((v - (lo + hi) / 2) / np.maximum(size, 1e-6), f, size)
    print('CZESC', name, len(v), len(f), np.round(size, 3))

def cloth(o, frames, pressure=0, pin=None, shrink=0, mass=.3, bend=.5, stiff=15, gravity=0, collide=None, selfc=False):
    if collide: collide.modifiers.new('c', 'COLLISION'); collide.collision.thickness_outer = .012
    m = o.modifiers.new('cl', 'CLOTH'); s = m.settings
    s.quality = 7; s.mass = mass; s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff * .6; s.bending_stiffness = bend
    s.effector_weights.gravity = gravity; s.shrink_min = shrink
    if pressure: s.use_pressure = True; s.uniform_pressure_force = pressure
    if pin: s.vertex_group_mass = pin
    m.collision_settings.use_collision = bool(collide); m.collision_settings.use_self_collision = selfc
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    sc.frame_start, sc.frame_end = 1, frames
    for f in range(1, frames + 1): sc.frame_set(f)
def smooth(o, it=2, fac=.5):
    m = o.modifiers.new('s', 'SMOOTH'); m.iterations = it; m.factor = fac

# --- poduszka dekoracyjna / do spania: dwie płachty zszyte brzegiem i napompowane
def pillow(name, w, h, press, seed, tris, corner=.0):
    n = 26; vs, fs, idx = [], [], {}
    for side in (1, -1):
        for j in range(n + 1):
            for i in range(n + 1):
                edge = i in (0, n) or j in (0, n)
                if edge and side < 0: idx[side, i, j] = idx[1, i, j]; continue
                u, v = i / n * 2 - 1, j / n * 2 - 1
                x, y = u * (1 - .06 * (1 - v * v) * 0 - corner * v * v), v * (1 - corner * u * u)
                idx[side, i, j] = len(vs)
                vs.append((x * w / 2, y * h / 2, side * (0 if edge else .012 + .004 * mn.noise(Vector((u * 3 + seed, v * 3, side))))))
        for j in range(n):
            for i in range(n):
                q = [idx[side, i, j], idx[side, i + 1, j], idx[side, i + 1, j + 1], idx[side, i, j + 1]]
                fs.append(q if side > 0 else q[::-1])
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.update(); o = obj(name, me)
    cloth(o, 45, pressure=press, bend=.15, stiff=25, shrink=-.04)
    smooth(o, 1, .3); m = o.modifiers.new('ss', 'SUBSURF'); m.levels = 1
    keep(name, o, tris)
pillow('pillow', .46, .46, 9, 1.3, 1100, .03)
pillow('pillow_bed', .70, .48, 6, 4.1, 1100, .02)

# --- siedzisko i oparcie: pudło z materiału, napompowane, z wyraźnym szwem na krawędziach
def boxcushion(name, w, d, h, press, seed, tris):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=.025, segments=2, affect='EDGES', profile=.6)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .1], cuts=18, use_grid_fill=True)
    for v in bm.verts: v.co += v.normal * .004 * mn.noise(Vector((v.co.x * 9 + seed, v.co.y * 9, v.co.z * 9)))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = obj(name, me)
    cloth(o, 24, pressure=press, bend=3, stiff=60, shrink=0)
    smooth(o, 2, .4); keep(name, o, tris)
boxcushion('seat', .70, .68, .15, .55, 2.0, 1000)
boxcushion('back', .70, .18, .44, .7, 7.0, 1000)

# --- kołdra: opada na materac, boki zwisają i się marszczą
def duvet():
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(1.62, 2.4, .5), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=.05, segments=3, affect='EDGES'); bmesh.ops.translate(bm, vec=(0, .55, -.25), verts=bm.verts)
    cm = bpy.data.meshes.new('mat'); bm.to_mesh(cm); bm.free(); col = obj('mat', cm)
    def fn(u, v):
        x, y = (u - .5) * 2.12, (v - .5) * 1.75
        return (x, y, .05 + .03 * mn.noise(Vector((x * 2.6, y * 2.6, .4))))
    o = obj('duvet', grid(56, 44, fn))
    g = o.vertex_groups.new(name='pin')
    for v in o.data.vertices:
        if abs(v.co.x) < .74 and v.co.y > -.60: g.add([v.index], 1, 'ADD'); v.co.z = .022 + .016 * mn.noise(Vector((v.co.x * 4.2, v.co.y * 4.2, .4))) + .008 * mn.noise(Vector((v.co.x * 11, v.co.y * 9, 2)))
    cloth(o, 45, gravity=1, mass=.5, bend=2.5, stiff=12, collide=col, pin='pin')
    smooth(o, 2, .5)
    m = o.modifiers.new('so', 'SOLIDIFY'); m.thickness = .05; m.offset = 1
    m = o.modifiers.new('s2', 'SMOOTH'); m.iterations = 2
    keep('duvet', o, 3000); col.hide_viewport = True; bpy.data.objects.remove(col)
duvet()

# --- skorupa krzesła tapicerowanego i hokera (siedzisko przechodzi w oparcie)
def shell(name, back, lean, tris, wide=.0):
    def fn(u, v):
        a = (u - .5) * 2; t = v
        L = .46 + back; s = t * L
        if s < .40: y, z = -.23 + s, .0
        elif s < .40 + .13:
            k = (s - .40) / .13 * (math.pi / 2 - lean); R = .13 / (math.pi / 2 - lean)
            y, z = .17 + math.sin(k) * R, R - math.cos(k) * R
        else:
            k = math.pi / 2 - lean; R = .13 / k; e = s - .53
            y, z = .17 + math.sin(k) * R + math.cos(k) * e, R - math.cos(k) * R + math.sin(k) * e
        w = .23 * (1 - .10 * abs(t * 2 - 1) ** 6) * (1 + wide * math.sin(t * math.pi))
        cup = .055 * a * a * (.35 + .9 * min(1, t * 1.6))
        up = min(1, max(0, (s - .36) / .2))
        # zaokrąglone narożniki
        r = max(0, abs(t * 2 - 1) - .80) / .20; w *= math.sqrt(max(0.0, 1 - (r * .62) ** 2))
        return (a * w, y - cup * 1.1 * up, z + cup * (1 - up))
    o = obj(name, grid(18, 26, fn))
    m = o.modifiers.new('so', 'SOLIDIFY'); m.thickness = .035; m.offset = 0
    m = o.modifiers.new('ss', 'SUBSURF'); m.levels = 1
    keep(name, o, tris)
shell('chair_shell', .40, .22, 1400, .06)
shell('stool_shell', .16, .30, 1000, .02)

# --- ceramika: przekroje owalne (superelipsa) piętro po piętrze
def loft(name, rings, tris, n=40, sub=1):
    """rings: (z, rx, ry_przód, ry_tył, y0, wykładnik); przód = -y w Blenderze"""
    vs, fs = [], []
    for z, rx, rf, rb, y0, e in rings:
        for i in range(n):
            a = 2 * math.pi * i / n; c, s = math.cos(a), math.sin(a)
            x = math.copysign(abs(c) ** (2 / e), c) * rx; y = math.copysign(abs(s) ** (2 / e), s) * (rf if s < 0 else rb)
            vs.append((x, y0 + y, z))
    for j in range(len(rings) - 1):
        for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    fs.append(tuple(range(n))[::-1]); fs.append(tuple((len(rings) - 1) * n + i for i in range(n)))
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.update(); o = obj(name, me)
    if sub: m = o.modifiers.new('ss', 'SUBSURF'); m.levels = sub
    keep(name, o, tris)
loft('wc_bowl', [(0, .115, .16, .20, .02, 2.6), (.02, .12, .165, .20, .02, 2.6), (.12, .12, .17, .20, .02, 2.5), (.24, .15, .235, .20, .02, 2.4), (.34, .18, .29, .20, .02, 2.3), (.385, .185, .30, .20, .02, 2.3), (.40, .182, .297, .197, .02, 2.3)], 1200)
loft('wc_lid', [(0, .183, .30, .185, .0, 2.3), (.006, .187, .304, .188, 0, 2.3), (.026, .187, .304, .188, 0, 2.3), (.036, .178, .294, .18, 0, 2.3), (.040, .12, .2, .12, 0, 2.2)], 700)
loft('tub', [(0, .70, .27, .27, 0, 4), (.02, .73, .29, .29, 0, 4), (.30, .80, .335, .335, 0, 4.2), (.545, .845, .37, .37, 0, 4.4), (.575, .855, .38, .38, 0, 4.4), (.582, .84, .365, .365, 0, 4.4), (.575, .80, .325, .325, 0, 4.2), (.52, .775, .30, .30, 0, 4), (.25, .70, .25, .25, 0, 3.6), (.15, .60, .20, .20, 0, 3.2), (.135, .3, .1, .1, 0, 2.6)], 1700, 56)
loft('basin', [(0, .17, .12, .12, 0, 3), (.01, .20, .15, .15, 0, 3.4), (.09, .255, .185, .185, 0, 4), (.115, .26, .19, .19, 0, 4), (.118, .25, .18, .18, 0, 4), (.10, .238, .168, .168, 0, 3.8), (.04, .19, .13, .13, 0, 3.2), (.025, .06, .05, .05, 0, 2.4)], 1200)
loft('kettle', [(0, .078, .078, .078, 0, 2), (.01, .084, .084, .084, 0, 2), (.10, .078, .078, .078, 0, 2), (.17, .062, .062, .062, 0, 2), (.185, .052, .052, .052, 0, 2), (.195, .03, .03, .03, 0, 2), (.20, .012, .012, .012, 0, 2), (.22, .013, .013, .013, 0, 2)], 500, 24)

# --- bateria: rura w łuk
def tube(name, pts, r, tris, res=6):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 3; cu.use_fill_caps = True
    sp = cu.splines.new('NURBS'); sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts): p.co = (*q, 1)
    sp.use_endpoint_u = True; sp.order_u = 4; sp.resolution_u = res
    o = bpy.data.objects.new(name, cu); sc.collection.objects.link(o); keep(name, o, tris)
tube('faucet', [(0, 0, 0), (0, 0, .12), (0, 0, .24), (0, 0, .36), (0, -.10, .40), (0, -.20, .36), (0, -.205, .27), (0, -.205, .24)], .012, 420)

# --- liście: monstera (wycięcia) i fikus (gładki, lekko wygięty)
def leaf(name, mon, tris):
    n, k = (40, 5) if mon else (14, 3)
    rows = []
    for j in range(n + 1):
        t = j / n; L = t
        w = (math.sin(math.pi * min(1, t * .92 + .06)) ** .62) * (.46 if mon else .25) * (1 - .30 * t)
        if t in (0, 1): w = .004
        cut = 1.0
        if mon and .12 < t < .93: cut = .36 + .64 * min(1, abs(math.sin(t * math.pi * 5.6)) * 2.3)
        rows.append((L, w, cut))
    vs, fs = [], []
    for L, w, cut in rows:
        for i in range(-k, k + 1):
            a = i / k; x = a * w * (cut if abs(a) > .35 else 1) if mon else a * w
            z = .10 * abs(x) * 1.6 - .28 * L * L + .10 * L + (.012 * math.sin(L * 34) * abs(a) if mon else .02 * math.sin(L * 9) * a)
            vs.append((x, L + (abs(x) * .28 if mon else 0), z))
    m = 2 * k + 1
    for j in range(n):
        for i in range(m - 1): fs.append((j * m + i, j * m + i + 1, (j + 1) * m + i + 1, (j + 1) * m + i))
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.update(); keep(name, obj(name, me), tris)
leaf('monstera', True, 700); leaf('ficus', False, 120)

# --- zapis
blob, meta = b'', {}
for k, (v, f, size) in parts.items():
    p = np.round(np.clip(v, -.5, .5) * 65534).astype('<i2').tobytes()
    if len(p) % 4: p += b'\0' * (4 - len(p) % 4)
    i = f.astype('<u2').tobytes()
    if len(i) % 4: i += b'\0' * (4 - len(i) % 4)
    meta[k] = [len(blob), len(v), len(blob) + len(p), len(f) * 3, *[round(float(s), 4) for s in size]]
    blob += p + i
os.makedirs(os.path.join(root, 'src', 'assets'), exist_ok=True)
open(os.path.join(root, 'src', 'assets', 'parts.bin'), 'wb').write(blob)
json.dump(meta, open(os.path.join(root, 'src', 'assets', 'parts.json'), 'w'), separators=(',', ':'))
print('RAZEM', len(blob))

# --- arkusz poglądowy (tylko do sprawdzenia)
if '--podglad' in sys.argv:
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for n, (k, (v, f, size)) in enumerate(parts.items()):
        s = size / size.max() * .85
        q = v * s; q = np.stack([q[:, 0], -q[:, 2], q[:, 1]], 1)
        me = bpy.data.meshes.new(k); me.from_pydata(q.tolist(), [], f.tolist()); me.shade_smooth()
        o = obj(k, me); o.location = (n % 6 * 1.15, -(n // 6) * 1.4, 0); o.rotation_euler = (0, 0, .5)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 7.4; d = Vector((0, -1, .8)).normalized()
    cam.location = Vector((2.9, -1.4, 0)) + d * 12; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = 3; l.rotation_euler = (.6, .5, 0); sc.collection.objects.link(l)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.5, .55, .6, 1)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1400, 900; sc.render.filepath = sys.argv[-1]; bpy.ops.render.render(write_still=True)

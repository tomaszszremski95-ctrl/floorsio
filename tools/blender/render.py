# Rendery salonu z przykładowego mieszkania na stronę floorsio.pl (te same modele i to samo ułożenie paneli co w aplikacji).
# blender -b -P tools/blender/render.py -- <katalog z export.mjs> <katalog wyników> still <nr podłogi> [szer wys próbki]
#                                                                  … anim <klatka od> <klatka do> [szer wys próbki]
import bpy, bmesh, sys, os, math, random
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene import *
a = sys.argv[sys.argv.index('--') + 1:]; src, out, mode = a[:3]; nums = [int(x) for x in a[3:]]
bpy.ops.wm.read_factory_settings(use_empty=True)
pk = Pack(os.path.join(src, 'hero')); R = pk.json
anim = mode == 'anim'; rest = nums[2:] if anim else nums[1:]
W, H, S = rest if rest else ((1280, 720, 48) if anim else (1920, 1080, 160))
sc = cycles(S, W, H); FPS = 24; sc.render.fps = FPS
V = lambda x, y, z=0: Vector((x / 100, -y / 100, z / 100))   # cm aplikacji → metry Blendera
def obj(me, name='o'): o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
def simple(c, r=.9, **k):
    m = bpy.data.materials.new('s'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*(srgb(c) if isinstance(c, str) else c), 1); b.inputs['Roughness'].default_value = r
    for n, v in k.items(): b.inputs[n.replace('_', ' ')].default_value = v
    return m
def box(p, q, z0, z1, nrm, t0, t1, m):
    """prostopadłościan wzdłuż odcinka p→q (cm), grubość od t0 do t1 w kierunku nrm"""
    n = Vector((nrm[0], -nrm[1], 0)); A, B = V(*p), V(*q); vs = []
    for z in (z0, z1):
        for P, t in ((A, t0), (B, t0), (B, t1), (A, t1)): vs.append(P + n * t / 100 + Vector((0, 0, z / 100)))
    me = bpy.data.meshes.new('b'); me.from_pydata(vs, [], [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]); me.materials.append(m); return obj(me)
# ---- podłoga: każda deska osobno, ze ściętą krawędzią
def floor_mat(fl):
    m = bpy.data.materials.new('deska'); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links; b = N['Principled BSDF']
    uv = N.new('ShaderNodeUVMap'); uv.uv_map = 'uv'; t = N.new('ShaderNodeTexImage'); t.image = image('wood.webp'); L.new(uv.outputs[0], t.inputs[0])
    r = N.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; g, d = srgb(fl['grain']), srgb(fl['base'])
    e[0].position = .10; e[0].color = (*[x * .45 for x in g], 1); e[1].position = .66; e[1].color = (*[min(1, x * 1.05) for x in d], 1); x = e.new(.27); x.color = (*g, 1); x = e.new(.53); x.color = (*d, 1)
    L.new(t.outputs[0], r.inputs[0]); at = N.new('ShaderNodeVertexColor'); at.layer_name = 'tint'; mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
    L.new(r.outputs[0], mx.inputs[6]); L.new(at.outputs[0], mx.inputs[7]); L.new(mx.outputs[2], b.inputs['Base Color'])
    rr = N.new('ShaderNodeMapRange'); rr.inputs[1].default_value = .2; rr.inputs[2].default_value = .6; rr.inputs[3].default_value = .52; rr.inputs[4].default_value = .33; L.new(t.outputs[0], rr.inputs[0]); L.new(rr.outputs[0], b.inputs['Roughness'])
    u = N.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .22; u.inputs['Distance'].default_value = .0012; L.new(t.outputs[0], u.inputs['Height']); L.new(u.outputs[0], b.inputs['Normal']); return m
def planks(fl, split):
    mat = floor_mat(fl); rnd = random.Random(5); res = []; big = bmesh.new() if not split else None
    for i, pc in enumerate(fl['pieces']):
        bm = bmesh.new(); vs = [bm.verts.new(V(x, y)) for x, y in pc['poly']]
        try: f = bm.faces.new(vs)
        except ValueError: bm.free(); continue
        ge = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, verts=[v for v in ge['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, .008))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.verts.ensure_lookup_table()
        top = [e for e in bm.edges if all(v.co.z > .004 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=top, offset=.0011, segments=1, affect='EDGES'); ul = bm.loops.layers.uv.new('uv'); cl = bm.loops.layers.float_color.new('tint')
        row = rnd.randrange(8); L0 = min(1, fl['L'] / 130); ou = rnd.random() * (1 - L0); fx = rnd.random() < .5; sh = min(1, fl['W'] / 19.5); ov = rnd.random() * (1 - sh); k = 1 + rnd.uniform(-.17, .12)
        ax, pe, o = pc['ax'], pc['pe'], pc['o']; det = ax[0] * pe[1] - ax[1] * pe[0]
        for fc in bm.faces:
            for lp in fc.loops:
                x, y = lp.vert.co.x * 100 - o[0], -lp.vert.co.y * 100 - o[1]; l, w = (x * pe[1] - y * pe[0]) / det, (ax[0] * y - ax[1] * x) / det
                u = min(1, max(0, (l - pc['off']) / fl['L'])); u = 1 - u if fx else u; v = min(1, max(0, w / fl['W'])) * sh + ov
                lp[ul].uv = (ou + u * L0, 1 - (row + .01 + v * .98) / 12); lp[cl] = (k, k * .995, k * .985, 1)
        me = bpy.data.meshes.new('d'); bm.to_mesh(me); bm.free()
        if split: me.materials.append(mat); o2 = obj(me, 'deska'); res.append((pc, o2))
        else: big.from_mesh(me); bpy.data.meshes.remove(me)
    if not split: me = bpy.data.meshes.new('podloga'); big.to_mesh(me); big.free(); me.materials.append(mat); res = obj(me, 'podloga')
    return res
# ---- pokój
skirt = []
pts = [(p['x'], p['y']) for p in R['pts']]; n = len(pts); HH = R['height']
wall, white, joint = simple('#ece7df', .95), simple('#f6f4f0', .45), simple('#2a1d12', 1)
base = bpy.data.meshes.new('wylewka'); base.from_pydata([V(x, y, -.2) for x, y in pts], [], [tuple(range(n))]); base.materials.append(simple('#8d877e', .95) if anim else joint); obj(base)
ce = bpy.data.meshes.new('sufit'); ce.from_pydata([V(x, y, HH) for x, y in pts], [], [tuple(range(n))]); ce.materials.append(simple('#f7f5f1', .95)); obj(ce)
for i in range(n):
    p, q = pts[i], pts[(i + 1) % n]; L = math.dist(p, q); d = ((q[0] - p[0]) / L, (q[1] - p[1]) / L); out_ = (d[1], -d[0])   # punkty zgodnie z zegarem na ekranie → na zewnątrz
    P = lambda s: (p[0] + d[0] * s, p[1] + d[1] * s); hide = i == 4   # za kamerą
    x = -12; cuts = sorted([o for o in R['openings'] if o['wall'] == i], key=lambda o: o['at'])
    def seg(s0, s1, z0, z1):
        if s1 - s0 > .5 and z1 - z0 > .5:
            o = box(P(s0), P(s1), z0, z1, out_, 0, 22, wall)
            if hide: o.visible_camera = False
    for o in cuts:
        s0, s1 = o['at'], o['at'] + o['width']; win = o['type'] == 'window'; sill = (0 if o.get('balcony') else o.get('sill') or 85) if win else 0; top = sill + (o.get('height') or 150) if win else 205
        seg(x, s0, 0, HH); seg(s0, s1, 0, sill); seg(s0, s1, top, HH); x = s1
        if win:
            for u0, u1, z0, z1 in ((s0, s1, sill, sill + 6), (s0, s1, top - 6, top), (s0, s0 + 6, sill, top), (s1 - 6, s1, sill, top), ((s0 + s1) / 2 - 4, (s0 + s1) / 2 + 4, sill, top)): box(P(u0), P(u1), z0, z1, out_, 12, 19, white)
            box(P(s0 - 4), P(s1 + 4), sill - 3, sill, out_, -7, 12, white)
    seg(x, L + 12, 0, HH)
    if not hide:
        prev = 0
        for o in [c for c in cuts if c['type'] != 'window'] + [None]:
            e = o['at'] - 7 if o else L
            skirt.append(box(P(prev), P(e), .8, 8.8, out_, -1.5, 0, white)); prev = o['at'] + o['width'] + 7 if o else L
# ---- meble
order = ['rug', 'k_oven', 'k_dish', 'k_sink', 'k_tall', 'k_fridge', 'k_hood', 'k_wall', 'corner', 'coffee', 'table', 'chair', 'ficus', 'shelf', 'picture', 'tv']
furn = []
for f in sorted(R['furniture'], key=lambda f: order.index(f['type']) if f['type'] in order else 99):
    if f['type'] in ('tv', 'rug', 'shelf'): continue   # nie zasłaniają podłogi
    if f['type'] == 'ficus': f['x'], f['y'] = 383, 338
    if f['type'] == 'coffee': f['x'], f['y'] = 165, 268
    g = pk.group(f['meshes'], f['type']); g.location = V(f['x'], f['y'], f['elev'] + .8); g.rotation_euler.z = -math.radians(f['rot']); g.scale = [.82 if f['type'] == 'ficus' else 1] * 3; furn.append((f, g))
# lampa nad stołem
blk = simple('#1e1c1a', .4)
for r0, r1, h, z, m in ((.004, .004, .62, HH / 100 - .31, blk), (.20, .05, .17, HH / 100 - .69, blk)): bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=r0, radius2=r1, depth=h, location=V(500, 190) + Vector((0, 0, z))); bpy.context.object.data.materials.append(m)
bpy.ops.mesh.primitive_uv_sphere_add(radius=.05, location=V(500, 190) + Vector((0, 0, HH / 100 - .76))); bpy.context.object.data.materials.append(simple('#fff4dd', .4, Emission_Color=(1, .8, .5, 1), Emission_Strength=6))
# ---- światło: słońce przez okna + niebo z panoramy
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; e = nt.nodes.new('ShaderNodeTexEnvironment'); e.image = image('view.webp', False); nt.links.new(e.outputs[0], nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value = 1.7
sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); sun.data.energy = 5.5; sun.data.angle = .012; sun.data.color = (1, .90, .76); sun.rotation_euler = Vector((.30, -.86, -.50)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(sun)
def area(loc, to, size, p, c=(1, 1, 1)):
    l = bpy.data.objects.new('a', bpy.data.lights.new('a', 'AREA')); l.data.energy = p; l.data.size = size; l.data.color = c; l.location = loc; l.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); l.visible_camera = False; l.visible_glossy = False; sc.collection.objects.link(l)
area(V(225, -40, 175), V(225, 260, 60), 1.5, 55, (.92, .96, 1)); area(V(660, 150, 150), V(300, 200, 60), 1.8, 70, (.95, .97, 1)); area(V(230, 470, 245), V(300, 200, 40), 2.6, 60, (1, .96, .9))
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 21; cam.data.clip_start = .05
def look(p, t): cam.location = p; cam.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler()
look(V(118, 545, 158), V(338, 130, 78))
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .35
os.makedirs(out, exist_ok=True)
if not anim:
    k = nums[0]; planks(R['floors'][k], False)
    sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = os.path.join(out, f'salon-{k}.png'); bpy.ops.render.render(write_still=True); print('RENDER', sc.render.filepath)
else:
    # deski: rzędami od ściany z oknem do kamery; potem meble po kolei. Całość 6,5 s
    sc.render.use_persistent_data = True; sc.cycles.use_animated_seed = False if hasattr(sc.cycles, 'use_animated_seed') else None
    T_FLOOR, T_F0, N = 70, 66, 156; ps = planks(R['floors'][0], True); key = lambda t: (t[0]['row'], t[0]['o'][0]); ps.sort(key=key)
    def drop(o, f0, h, dur, tilt=0):
        z = o.location.z; o.location.z = z + h; o.keyframe_insert('location', index=2, frame=f0); o.location.z = z; o.keyframe_insert('location', index=2, frame=f0 + dur)
        if tilt: o.rotation_euler.x = tilt; o.keyframe_insert('rotation_euler', index=0, frame=f0); o.rotation_euler.x = 0; o.keyframe_insert('rotation_euler', index=0, frame=f0 + dur)
        kids = [o] + list(o.children)
        for q in kids:
            q.hide_render = True; q.keyframe_insert('hide_render', frame=0); q.hide_render = False; q.keyframe_insert('hide_render', frame=f0)
    for i, (pc, o) in enumerate(ps): drop(o, 3 + int(i / len(ps) * T_FLOOR), .55, 11)
    for i, o in enumerate(skirt): drop(o, T_F0 - 3 + i * 2, .12, 8)
    for i, (f, g) in enumerate(furn): drop(g, T_F0 + 6 + int(i / len(furn) * 58), .02 if f['type'] == 'rug' else .5, 12)
    for act in bpy.data.actions:
        for fc in getattr(act, 'fcurves', None) or [c for ly in act.layers for st in ly.strips for cb in st.channelbags for c in cb.fcurves]:
            for kp in fc.keyframe_points:
                if fc.data_path != 'hide_render': kp.interpolation = 'CUBIC'; kp.easing = 'EASE_OUT'
    sc.frame_start, sc.frame_end = nums[0], nums[1]
    sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = os.path.join(out, 'f-'); bpy.ops.render.render(animation=True); print('RENDER OK')

# Wspólne: wczytanie modeli z tools/blender/export.mjs i materiały zbliżone do tych w aplikacji.
import bpy, json, os, numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_m = {}
def image(name, noncolor=True):
    p = os.path.join(ROOT, 'src', 'assets', name); i = bpy.data.images.get(name) or bpy.data.images.load(p)
    if noncolor: i.colorspace_settings.name = 'Non-Color'
    return i
def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]; return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]
def material(m):
    key = json.dumps(m, sort_keys=True)
    if key in _m: return _m[key]
    x = bpy.data.materials.new('m'); x.use_nodes = True; nt = x.node_tree; b = nt.nodes['Principled BSDF']; _m[key] = x
    b.inputs['Base Color'].default_value = (*m['c'], 1); b.inputs['Roughness'].default_value = max(.03, m['r']); b.inputs['Metallic'].default_value = m['k']
    b.inputs['Coat Weight'].default_value = m['cc']
    if m['ei']: b.inputs['Emission Color'].default_value = (*m['e'], 1); b.inputs['Emission Strength'].default_value = m['ei'] * 1.4
    if m['a'] < 1: b.inputs['Transmission Weight'].default_value = 1; b.inputs['Roughness'].default_value = .02; b.inputs['IOR'].default_value = 1.05; b.inputs['Base Color'].default_value = (.93, .97, .98, 1)
    L, N = nt.links, nt.nodes
    uv = N.new('ShaderNodeUVMap'); uv.uv_map = 'uv'
    if m['t'] == 'wood':
        t = N.new('ShaderNodeTexImage'); t.image = image('veneer.webp'); t.extension = 'MIRROR'; L.new(uv.outputs[0], t.inputs[0])
        r = N.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; d = m['c']
        e[0].position = .12; e[0].color = (d[0] * .42, d[1] * .33, d[2] * .25, 1); e[1].position = .62; e[1].color = (*[min(1, v * 1.02) for v in d], 1)
        L.new(t.outputs[0], r.inputs[0]); L.new(r.outputs[0], b.inputs['Base Color'])
        u = N.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .12; u.inputs['Distance'].default_value = .002; L.new(t.outputs[0], u.inputs['Height']); L.new(u.outputs[0], b.inputs['Normal'])
    elif m['t'] in ('fabric', 'rug'):
        w = N.new('ShaderNodeTexNoise'); w.inputs['Scale'].default_value = 130 if m['t'] == 'fabric' else 900; w.inputs['Detail'].default_value = 3; L.new(uv.outputs[0], w.inputs['Vector'])
        u = N.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .3; u.inputs['Distance'].default_value = .0025; L.new(w.outputs[0], u.inputs['Height']); L.new(u.outputs[0], b.inputs['Normal'])
        b.inputs['Sheen Weight'].default_value = .25; b.inputs['Sheen Roughness'].default_value = .5
    return x
class Pack:
    def __init__(s, base):
        s.json = json.load(open(base + '.json', encoding='utf8')); s.buf = open(base + '.bin', 'rb').read()
    def mesh(s, m):
        nv = m['p'][1]; g = lambda o, n, t=np.float32: np.frombuffer(s.buf, t, n, o)
        p = g(m['p'][0], nv * 3).reshape(-1, 3); n = g(m['n'], nv * 3).reshape(-1, 3); f = g(m['i'][0], m['i'][1], np.uint32).reshape(-1, 3); uv = g(m['u'], nv * 2).reshape(-1, 2)
        q = np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1); k = np.stack([n[:, 0], -n[:, 2], n[:, 1]], 1)
        me = bpy.data.meshes.new('f'); me.vertices.add(nv); me.vertices.foreach_set('co', q.ravel())
        me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.ravel().astype(np.int32)); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype=np.int32))
        l = me.uv_layers.new(name='uv'); l.data.foreach_set('uv', uv[f.ravel()].ravel()); me.update(calc_edges=True); me.validate(clean_customdata=False)
        me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), dtype=bool))
        if len(me.loops) == f.size: me.normals_split_custom_set(k[f.ravel()].tolist())
        me.materials.append(material(m['m'])); return me
    def group(s, meshes, name='g'):
        e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e)
        for m in meshes: o = bpy.data.objects.new(name, s.mesh(m)); bpy.context.scene.collection.objects.link(o); o.parent = e
        return e
def cycles(samples, w, h):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    sc.cycles.device = 'GPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.denoiser = 'OPTIX'
    sc.render.resolution_x, sc.render.resolution_y = w, h; return sc

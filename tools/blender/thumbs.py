# Miniatury mebli do okna „Dodaj mebel”: blender -b -P tools/blender/thumbs.py -- <katalog z export.mjs>
# → src/assets/thumbs.webp (siatka 10 kolumn, pole 144×108) + thumbs.json (kolejność typów)
import bpy, sys, os, math, json
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene import *
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module='cycles') if 'cycles' not in bpy.context.preferences.addons else None
src = sys.argv[sys.argv.index('--') + 1]; pk = Pack(os.path.join(src, 'catalog'))
C, CW, CH = 10, 144, 108; rows = math.ceil(len(pk.json) / C); sc = cycles(48, C * CW, rows * CH)
d = Vector((.62, -1, .62)).normalized(); q = (-d).to_track_quat('-Z', 'Y'); right, up = q @ Vector((1, 0, 0)), q @ Vector((0, 1, 0))
AX = CW / CH; catch = bpy.data.materials.new('c')
for i, f in enumerate(pk.json):
    g = pk.group(f['meshes'], f['type']); bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in g.children for v in o.data.vertices]
    a = [p.dot(right) for p in pts]; b = [p.dot(up) for p in pts]
    k = min(AX * .86 / (max(a) - min(a)), .86 / (max(b) - min(b)))
    pos = right * ((i % C + .5) * AX) - up * (i // C + .5)
    ctr = right * ((max(a) + min(a)) / 2) + up * ((max(b) + min(b)) / 2)
    g.scale = (k, k, k); g.location = pos - ctr * k
    if f['elev'] < 5 and f['type'] != 'rug':
        me = bpy.data.meshes.new('s'); w, dd = f['w'] / 200 * 1.1, f['d'] / 200 * 1.2; me.from_pydata([(-w, -dd, 0), (w, -dd, 0), (w, dd, 0), (-w, dd, 0)], [], [(0, 1, 2, 3)]); o = bpy.data.objects.new('s', me); sc.collection.objects.link(o); o.is_shadow_catcher = True; o.scale = (k, k, k); o.location = g.location
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(C * AX, rows)
cam.rotation_euler = q.to_euler(); cam.location = right * (C * AX / 2) - up * (rows / 2) + d * 30; cam.data.clip_end = 100
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; e = nt.nodes.new('ShaderNodeTexGradient'); m = nt.nodes.new('ShaderNodeValToRGB'); t = nt.nodes.new('ShaderNodeTexCoord'); z = nt.nodes.new('ShaderNodeSeparateXYZ')
nt.links.new(t.outputs['Generated'], z.inputs[0]); nt.links.new(z.outputs['Z'], m.inputs[0]); m.color_ramp.elements[0].color = (.35, .33, .3, 1); m.color_ramp.elements[1].color = (1, 1, 1, 1); nt.links.new(m.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .85
l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = 2.6; l.data.angle = .25; l.rotation_euler = Vector((.55, -.35, -1)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(l)
sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.quality = 72
sc.render.filepath = os.path.join(ROOT, 'src', 'assets', 'thumbs.webp'); bpy.ops.render.render(write_still=True)
json.dump([f['type'] for f in pk.json], open(os.path.join(ROOT, 'src', 'assets', 'thumbs.json'), 'w'))
print('THUMBS', os.path.getsize(sc.render.filepath))
if len(sys.argv) > sys.argv.index('--') + 2:
    sc.render.film_transparent = False; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 88; sc.render.resolution_percentage = 135; sc.render.filepath = sys.argv[-1]; bpy.ops.render.render(write_still=True)

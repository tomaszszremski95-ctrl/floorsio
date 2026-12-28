# Widok za oknem: panorama 360° (łąka, drzewa, niebo). blender -b -P tools/blender/view.py → src/assets/view.webp
import bpy, math, os, random
from mathutils import Vector, noise as mn
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
def mat(name, c, var=.25, scale=3):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .95
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 8
    r = nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .3; r.color_ramp.elements[1].position = .7
    r.color_ramp.elements[0].color = (*[x * (1 - var) for x in c], 1); r.color_ramp.elements[1].color = (*[x * (1 + var) for x in c], 1)
    t = nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(t.outputs['Object'], n.inputs['Vector'])
    nt.links.new(n.outputs['Fac'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], b.inputs['Base Color']); return m
grass = mat('g', (.13, .22, .05), .35, .35); bark = mat('b', (.10, .07, .045)); greens = [mat(f'l{i}', c, .6, 5) for i, c in enumerate([(.10, .19, .045), (.14, .23, .05), (.07, .15, .05), (.19, .24, .06)])]
bpy.ops.mesh.primitive_grid_add(x_subdivisions=120, y_subdivisions=120, size=700); gr = bpy.context.object; gr.data.materials.append(grass)
for v in gr.data.vertices:
    d = v.co.length; v.co.z = mn.noise(v.co * .012) * 14 * min(1, max(0, (d - 30) / 120)) - 1.5
# korona = kilka zdeformowanych kul
def crown(m, seed):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1); o = bpy.context.object; o.data.materials.append(m)
    for v in o.data.vertices:
        n = v.co.normalized(); v.co = n * (1 + .42 * mn.noise(n * 1.7 + Vector((seed, 0, 0))) + .22 * mn.noise(n * 5 + Vector((0, seed, 0))) + .16 * mn.noise(n * 16))
        v.co.z *= .92
    o.data.shade_smooth(); o.location = (0, 0, -900); return o
crowns = [crown(greens[i % 4], i * 9.1) for i in range(8)]
def tree(x, y, h):
    z = -1.8
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=h * .025, depth=h * .5, location=(x, y, z + h * .25)); bpy.context.object.data.materials.append(bark)
    for k in range(3):
        c = random.choice(crowns); o = bpy.data.objects.new('t', c.data); sc.collection.objects.link(o)
        s = h * random.uniform(.20, .32); o.scale = (s, s, s * random.uniform(.9, 1.3)); o.rotation_euler.z = random.random() * 6.28
        o.location = (x + random.uniform(-.14, .14) * h, y + random.uniform(-.14, .14) * h, z + h * random.uniform(.55, .82))
for i in range(170):
    a = i / 170 * 2 * math.pi + random.uniform(-.05, .05); d = random.uniform(34, 75) if i % 3 else random.uniform(22, 34)
    if math.sin(a * 3) > .55 and d < 60: d += 60
    tree(math.cos(a) * d, math.sin(a) * d, random.uniform(6, 12))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; sky = nt.nodes.new('ShaderNodeTexSky')
sky.sun_elevation = math.radians(38); sky.sun_rotation = 1.0; sky.sun_disc = False
for k, v in (('air_density', 1.0), ('aerosol_density', 1.2), ('dust_density', 1.0)):
    try: setattr(sky, k, v)
    except Exception: pass
nt.links.new(sky.outputs[0], nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value = .22
l = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); l.data.energy = 3.2; l.data.color = (1, .93, .82); l.rotation_euler = (math.radians(50), 0, 1.0); sc.collection.objects.link(l)
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'PANO'
try: cam.data.panorama_type = 'EQUIRECTANGULAR'
except Exception: cam.data.cycles.panorama_type = 'EQUIRECTANGULAR'
cam.location = (0, 0, 1.6); cam.rotation_euler = (math.pi / 2, 0, 0)
p = bpy.context.preferences.addons['cycles'].preferences if 'cycles' in bpy.context.preferences.addons else None
sc.render.engine = 'CYCLES'
if p:
    p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = True
    sc.cycles.device = 'GPU'
sc.cycles.samples = 64; sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = .55
sc.render.resolution_x, sc.render.resolution_y = 1536, 768
sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.quality = 58; sc.render.image_settings.color_mode = 'RGB'
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sc.render.filepath = os.path.join(root, 'src', 'assets', 'view.webp'); bpy.ops.render.render(write_still=True)
print('VIEW', os.path.getsize(sc.render.filepath))

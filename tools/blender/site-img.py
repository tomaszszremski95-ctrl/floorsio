# Rendery z render.py → pliki strony. blender -b -P tools/blender/site-img.py -- <katalog hero> <site/img>
import bpy, sys, os
import numpy as np
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
sc = bpy.context.scene; sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.view_settings.exposure = 0; sc.view_settings.gamma = 1
def save(im, name, fmt, q):
    s = sc.render.image_settings; s.file_format = fmt; s.color_mode = 'RGB'; s.quality = q; im.save_render(os.path.join(out, name), scene=sc)
for k in range(4):
    im = bpy.data.images.load(os.path.abspath(os.path.join(src, f'salon-{k}.png'))); save(im, f'salon-{k}.webp', 'WEBP', 80)
    w, h = im.size; a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    c = a[45:45 + 192, 1010:1010 + 264]                     # kawałek podłogi przed progiem (wiersze od dołu)
    d = bpy.data.images.new(f'd{k}', 264, 192); d.pixels = c.ravel(); d.scale(132, 96); save(d, f'deska-{k}.webp', 'WEBP', 82)
print('SITE OK')

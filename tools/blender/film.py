# Klatki z render.py (anim) → film na stronę. blender -b -P tools/blender/film.py -- <katalog klatek> <wynik.mp4>
import bpy, sys, os, glob
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
sc = bpy.context.scene; fs = sorted(glob.glob(os.path.join(src, 'f-*.png')))
se = sc.sequence_editor_create(); st = se.strips
s = st.new_image('k', fs[0], 1, 1)
for f in fs[1:]: s.elements.append(os.path.basename(f))
s.frame_final_duration = len(fs)
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
sc.frame_start, sc.frame_end = 1, len(fs); r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage, r.fps = 1280, 720, 100, 24
if hasattr(r.image_settings, 'media_type'): r.image_settings.media_type = 'VIDEO'
r.image_settings.file_format = 'FFMPEG'; ff = r.ffmpeg; ff.format = 'MPEG4'; ff.codec = 'H264'; ff.constant_rate_factor = 'MEDIUM'; ff.ffmpeg_preset = 'BEST'; ff.gopsize = 24; ff.audio_codec = 'NONE'
r.filepath = os.path.abspath(out); r.use_file_extension = False; bpy.ops.render.render(animation=True)
# spis treści (moov) na początek pliku, żeby film ruszał przed pobraniem całości
import struct
b = open(out, 'rb').read(); at, i = {}, 0
while i < len(b): n, t = struct.unpack('>I4s', b[i:i + 8]); at[t] = (i, n); i += n
(mo, mn), (do, _) = at[b'moov'], at[b'mdat']
if mo > do:
    m = bytearray(b[mo:mo + mn]); k = m.find(b'stco')
    assert k > 0 and m.count(b'stco') == 1
    for j in range(struct.unpack('>I', m[k + 8:k + 12])[0]): p = k + 12 + 4 * j; m[p:p + 4] = struct.pack('>I', struct.unpack('>I', m[p:p + 4])[0] + mn)
    open(out, 'wb').write(b[:do] + bytes(m) + b[do:mo] + b[mo + mn:])
print('FILM', len(fs), os.path.getsize(out))

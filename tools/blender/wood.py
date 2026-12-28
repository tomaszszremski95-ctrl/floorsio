# Faktury desek: przekrój „pnia” (słoje = odległość od osi drzewa + szum), włókna, pory i sęki.
# (+ src/assets/veneer.webp: 768×768 okleina na meble i drzwi)
# blender -b -P tools/blender/wood.py  → src/assets/wood.webp (12 desek 1024×160 jedna pod drugą, odcienie szarości:
# 0,5 = kolor bazowy dekoru, ciemniej = słój, jaśniej = błysk). Kolor nadaje aplikacja (src/textures.js). Deski 8–11 mają sęki.
import bpy, numpy as np, os
W, H, N = 1024, 160, 12
LX, LY = 1.30, 0.195  # metry
rng = np.random.default_rng(20261228)

def noise_(nx, ny, w, h):
    """gładki szum: siatka nx×ny rozciągnięta do w×h"""
    g = rng.standard_normal((ny + 3, nx + 3))
    def ax(n, m):
        p = np.linspace(0, m, n, endpoint=False) + rng.random() * .99
        i = p.astype(int); f = p - i; return i, f * f * (3 - 2 * f)
    yi, yf = ax(h, ny); xi, xf = ax(w, nx)
    yf = yf[:, None]
    a = g[yi][:, xi] * (1 - xf) + g[yi][:, xi + 1] * xf
    b = g[yi + 1][:, xi] * (1 - xf) + g[yi + 1][:, xi + 1] * xf
    return a * (1 - yf) + b * yf

def board(W, H, LX, LY, flat, knots):
    noise = lambda nx, ny: noise_(nx, ny, W, H)
    x = np.linspace(0, LX, W)[None, :].repeat(H, 0)
    y = np.linspace(0, LY, H)[:, None].repeat(W, 1)
    yc = LY * rng.uniform(.3, .7) if flat else -rng.uniform(.12, .25)
    slope = rng.uniform(.018, .05) * rng.choice([-1, 1]) if flat else rng.uniform(-.01, .01)
    z = rng.uniform(.012, .03) + slope * (x - LX * rng.uniform(.2, .8)) + noise(4, 1) * .006
    dy = (y - yc) + noise(5, 1) * .007 + noise(14, 3) * .0016
    mask = np.zeros((H, W))
    for _ in range(rng.integers(1, 4) if knots else 0):
        kx, ky, s = rng.uniform(.08, LX - .08), rng.uniform(.03, LY - .03), rng.uniform(.004, .013)
        d = np.sqrt(((x - kx) / 1.35) ** 2 + (y - ky) ** 2)
        side = np.where(y > ky, 1, -1)
        dy = dy + side * s * 1.5 * np.exp(-(((x - kx) / (s * 6)) ** 2 + ((y - ky) / (s * 2.6)) ** 2)) * -1
        ring = .5 + .5 * np.cos(d / s * 14 + noise(20, 10) * .6)
        m = np.clip((s * 1.15 - d) / (s * .8), 0, 1)
        mask = np.maximum(mask, m * (.72 + .28 * ring))
        crack = np.exp(-((d - s * 1.1) / (s * .16)) ** 2) * .8
        mask = np.maximum(mask, crack)
    r = np.sqrt(dy ** 2 + (z * 2.4) ** 2)
    rw = rng.uniform(.0085, .0125)
    ph = r / rw + noise(6, 4) * .22 + noise(60, 24) * .05
    f = ph - np.floor(ph)
    late = np.where(f < .82, (f / .82) ** 2.6, 1 - (f - .82) / .18)   # powoli ciemnieje, szybko jaśnieje
    str_ring = .8 + noise(5, 3) * .28
    fib = noise(26, H - 4) * .55 + noise(90, H - 4) * .45                 # włókna wzdłuż deski
    fine = noise(220, H - 4)
    pores = np.clip(noise(150, H - 4) - 1.15, 0, 1.2) * (1.15 - late * .7)
    tone = -late * .30 * np.clip(str_ring, .3, 1.25) - fib.clip(-2, 2) * .05 - fine * .018 - pores * .30
    tone += noise(4, 2) * .035 + np.clip(noise(70, int(40 * LY / .195)) - 1.4, 0, 1) * .10   # plamy tonu i błyski rdzeniowe
    tone -= tone.mean()
    tone = tone - mask * (.36 + tone * .6)
    return np.clip(.5 + tone * .95, 0, 1)
# 2/3 desek: „katedry”, 1/3: proste słoje
out = [board(W, H, LX, LY, v % 3 != 2, v >= 8) for v in range(N)]
sheet = np.concatenate(out, 0)
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
def save(a, name, q):
    h, w = a.shape
    img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False); img.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), dtype=np.float32); px[..., :3] = a[::-1, :, None]
    img.pixels.foreach_set(px.ravel()); img.update(); img.file_format = 'WEBP'
    p = os.path.join(root, 'src', 'assets', name + '.webp'); img.save(filepath=p, quality=q)
    print('WOOD', name, os.path.getsize(p), 'srednia', float(a.mean()))
save(sheet, 'wood', 62)
save(board(768, 768, 1.0, .62, False, False), 'veneer', 50)

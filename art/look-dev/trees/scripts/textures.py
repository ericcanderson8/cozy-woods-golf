# Procedural textures for the tree look-dev, made with numpy (no image files from outside).
# Run inside Blender's Python or plain Python 3 with numpy: textures.make_all(out_dir) writes the PNGs.
# Everything tiles (bark) or has a clean alpha edge (leaf / needle cards).
import numpy as np, os, math

def _save_png(path, rgba):
    """Write an RGBA float array (H, W, 4), 0..1, as an 8-bit PNG using only zlib (no PIL needed)."""
    import zlib, struct
    a = (np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, c = a.shape
    raw = b''.join(b'\x00' + a[y].tobytes() for y in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)

def _srgb(h):
    h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)

def _field(n, sx, sy, seed):
    """Tileable smooth noise: white noise filtered in frequency space (anisotropic Gaussian), normalised to -1..1."""
    r = np.random.default_rng(seed)
    w = r.standard_normal((n, n))
    fy = np.fft.fftfreq(n)[:, None]; fx = np.fft.fftfreq(n)[None, :]
    g = np.exp(-((fx * sx) ** 2 + (fy * sy) ** 2))
    f = np.real(np.fft.ifft2(np.fft.fft2(w) * g))
    return f / (np.abs(f).max() + 1e-9)

def _normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)   # image rows go down, so flip y for OpenGL-style (+Y up) normal maps
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.concatenate([n * 0.5 + 0.5, np.ones(h.shape + (1,))], -1)

def bark(n, base, dark, seed, detail=1.0):
    """Furrowed bark: vertical ridges (texture Y = along the branch). Returns (albedo RGBA, normal RGBA, height)."""
    f1 = _field(n, n / 90, n / 7, seed)              # long vertical plates
    f2 = _field(n, n / 160, n / 22, seed + 1)
    ridges = 1 - np.abs(f1 * 0.7 + f2 * 0.3)           # ridged: bright plates, dark furrows
    ridges = ridges ** 2.2
    cross = _field(n, n / 30, n / 60, seed + 2)        # horizontal breaks in the plates
    fine = _field(n, n / 200, n / 200, seed + 3) * detail
    h = np.clip(ridges * (0.85 + 0.15 * cross) + 0.08 * fine, 0, 1)
    t = h[..., None]
    col = dark * (1 - t) + base * t
    col *= (1 + 0.10 * _field(n, n / 14, n / 14, seed + 4))[..., None]       # large blotches
    col *= (1 + 0.06 * fine)[..., None]
    alb = np.concatenate([np.clip(col, 0, 1), np.ones((n, n, 1))], -1)
    return alb, _normal_map(h, 3.0 * detail), h

def birch(n, seed, detail=1.0):
    """White birch bark: cream with short dark horizontal lenticels and a few dark patches."""
    base = _srgb('#E9E2D0'); dark = _srgb('#3B3530'); mid = _srgb('#C9C0AE')
    f = _field(n, n / 5, n / 90, seed)                 # horizontal streaks (stretched along X)
    lent = np.clip((np.abs(f) - 0.55) * 6, 0, 1)
    patch = np.clip((_field(n, n / 8, n / 10, seed + 1) - 0.6) * 4, 0, 1)
    fine = _field(n, n / 160, n / 160, seed + 2) * detail
    col = base * (1 - 0.12 * np.clip(fine, 0, 1))[..., None]
    col = col * (1 - 0.35 * np.clip(_field(n, n / 4, n / 40, seed + 3), 0, 1))[..., None] + mid * 0.0
    m = np.maximum(lent, patch * 0.9)[..., None]
    col = col * (1 - m) + dark * m
    h = 1 - np.maximum(lent, patch) * 0.6 + 0.05 * fine
    alb = np.concatenate([np.clip(col, 0, 1), np.ones((n, n, 1))], -1)
    return alb, _normal_map(h, 2.0 * detail), h

def _seg_dist(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy + 1e-12), 0, 1)
    return np.hypot(px - (ax + t * vx), py - (ay + t * vy)), t

def leaf_card(n, seed, n_leaves=6, leaf_len=0.36, width=0.38, serrate=0.0, hue_var=0.0, vein=0.25):
    """A sprig on a card: a stem up the middle with alternating leaves. Mostly light neutral-green so the
    per-card vertex colour sets the hue (green for broadleaf, gold/rust for autumn). V=0 is the stem end."""
    r = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:n, 0:n]; px = (xs + 0.5) / n; py = 1 - (ys + 0.5) / n   # py = 0 at the bottom row (V=0)
    rgb = np.zeros((n, n, 3), np.float32); alpha = np.zeros((n, n), np.float32)
    stem_top = 0.78
    d, _ = _seg_dist(px, py, 0.5, 0.0, 0.5, stem_top)
    stem = d < 0.012
    rgb[stem] = (0.55, 0.5, 0.35); alpha[stem] = 1
    for k in range(n_leaves + 1):
        if k < n_leaves:
            t = 0.22 + 0.56 * k / max(1, n_leaves - 1)
            side = 1 if k % 2 else -1
            ang = math.radians(90 - side * r.uniform(48, 66))
            L = leaf_len * r.uniform(0.85, 1.1) * (1.0 - 0.25 * t)
        else:
            t = stem_top; ang = math.radians(90 + r.uniform(-8, 8)); L = leaf_len * 0.95
        bx, by = 0.5, t * stem_top / 0.78 if k < n_leaves else stem_top
        ex, ey = bx + math.cos(ang) * L, by + math.sin(ang) * L
        ex = min(max(ex, 0.03 + 0 * L), 0.97); ey = min(ey, 0.985)
        ux, uy = (ex - bx), (ey - by); LL = math.hypot(ux, uy); ux, uy = ux / LL, uy / LL
        s = ((px - bx) * ux + (py - by) * uy) / LL                 # 0 at base, 1 at tip
        q = (-(px - bx) * uy + (py - by) * ux) / LL                # across, in leaf lengths
        prof = width * 0.5 * np.clip(np.sin(np.pi * np.clip(s, 0, 1)) ** 0.85 * (1 - 0.35 * s), 0, None)
        if serrate:
            prof = prof * (1 - serrate * (0.5 + 0.5 * np.sin(s * 70 + seed)))
        inside = (s > 0) & (s < 1) & (np.abs(q) < prof)
        lt = r.uniform(0.85, 1.05)
        tint = np.array([1.0, 1.0, 1.0]) if not hue_var else np.array([1 + r.uniform(-hue_var, hue_var * 1.5), 1.0, 1 - r.uniform(0, hue_var * 1.5)])
        across = np.where(prof > 0, q / (prof + 1e-6), 0)
        shade = lt * (0.88 + 0.12 * across) * (1 - 0.18 * np.abs(across) ** 3)
        rib = np.clip(1 - np.abs(q) / 0.006 * LL, 0, 1)
        side_v = np.clip(1 - np.abs(np.sin((s * 7 + np.abs(across) * 1.6) * np.pi)) / 0.12, 0, 1) * (np.abs(across) < 0.9)
        shade = shade * (1 - vein * 0.7 * np.maximum(rib, side_v * 0.5))
        col = np.array([0.92, 1.0, 0.86]) * tint
        rgb[inside] = (col[None, :] * shade[inside][:, None])
        alpha[inside] = 1
        # petiole
        dpet, _ = _seg_dist(px, py, 0.5, by, bx + ux * 0.04, by + uy * 0.04)
        m = dpet < 0.008; rgb[m] = (0.6, 0.55, 0.4); alpha[m] = 1
    out = np.concatenate([np.clip(rgb, 0, 1), alpha[..., None]], -1)
    out = _dilate_rgb(out)
    return out[::-1].copy() if False else out

def needle_card(n, seed, rows=26, needle_len=0.22, thick=0.008, hue_var=0.0):
    """A conifer spray: a twig up the middle with needles angled out both sides, plus a few side twigs."""
    r = np.random.default_rng(seed)
    ys, xs = np.mgrid[0:n, 0:n]; px = (xs + 0.5) / n; py = 1 - (ys + 0.5) / n
    rgb = np.zeros((n, n, 3), np.float32); alpha = np.zeros((n, n), np.float32)
    twigs = [(0.5, 0.0, 0.5, 0.95, 1.0)]
    for k in range(3):
        t = 0.3 + 0.2 * k; side = 1 if k % 2 else -1
        twigs.append((0.5, t, 0.5 + side * 0.28, t + 0.3, 0.6))
    for (ax, ay, bx, by, sc) in twigs:
        L = math.hypot(bx - ax, by - ay); ux, uy = (bx - ax) / L, (by - ay) / L
        for i in range(int(rows * sc * L)):
            t = (i + 0.5) / (rows * sc * L)
            cx, cy = ax + ux * L * t, ay + uy * L * t
            for side in (-1, 1):
                a = math.atan2(uy, ux) + side * math.radians(r.uniform(40, 60))
                nl = needle_len * sc * (1 - 0.55 * t) * r.uniform(0.8, 1.1)
                ex, ey = cx + math.cos(a) * nl, cy + math.sin(a) * nl
                bb = (px > min(cx, ex) - 0.02) & (px < max(cx, ex) + 0.02) & (py > min(cy, ey) - 0.02) & (py < max(cy, ey) + 0.02)
                if not bb.any(): continue
                d, tt = _seg_dist(px[bb], py[bb], cx, cy, ex, ey)
                m = d < thick * (1 - 0.6 * tt)
                v = r.uniform(0.8, 1.05) * (0.75 + 0.3 * tt)
                tint = np.array([1.0, 1.0, 1.0]) if not hue_var else np.array([1 + r.uniform(-hue_var, hue_var), 1, 1 + r.uniform(-hue_var, hue_var)])
                sub = rgb[bb]; sa = alpha[bb]
                sub[m] = (np.array([0.9, 1.0, 0.9]) * tint)[None, :] * v[m][:, None]; sa[m] = 1
                rgb[bb] = sub; alpha[bb] = sa
        d, _ = _seg_dist(px, py, ax, ay, bx, by)
        m = d < 0.009 * sc; rgb[m] = (0.55, 0.45, 0.3); alpha[m] = 1
    out = np.concatenate([np.clip(rgb, 0, 1), alpha[..., None]], -1)
    return _dilate_rgb(out)

def _dilate_rgb(img, steps=6):
    """Bleed colour into transparent pixels so mipmaps/filtering don't pull in black edges."""
    rgb = img[..., :3].copy(); a = img[..., 3] > 0.5
    filled = a.copy()
    for _ in range(steps):
        acc = np.zeros_like(rgb); cnt = np.zeros(a.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            m = np.roll(filled, (dy, dx), (0, 1))
            acc += np.roll(rgb, (dy, dx), (0, 1)) * m[..., None]; cnt += m
        new = (~filled) & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][:, None]; filled |= new
    rgb[~filled] = rgb[filled].mean(0)
    return np.concatenate([rgb, img[..., 3:]], -1)

def painted_bark(n, base, dark, light, seed, birch_marks=False):
    """Hand-painted look: long vertical strokes in a few flat value steps, darker at the bottom of each stroke."""
    f = _field(n, n / 70, n / 5, seed) * 0.7 + _field(n, n / 30, n / 3, seed + 1) * 0.3
    v = np.clip(f * 0.5 + 0.5, 0, 1)
    steps = np.floor(v * 4) / 3                                      # 4 flat value bands = brush strokes
    soft = steps * 0.75 + v * 0.25
    t = soft[..., None]
    col = np.where(t < 0.5, dark + (base - dark) * (t / 0.5), base + (light - base) * ((t - 0.5) / 0.5))
    if birch_marks:
        m = np.clip((np.abs(_field(n, n / 5, n / 80, seed + 2)) - 0.5) * 5, 0, 1)[..., None]
        col = col * (1 - m) + _srgb('#4A403A') * m
    return np.concatenate([np.clip(col, 0, 1), np.ones((n, n, 1))], -1)

def make_all(out):
    os.makedirs(out, exist_ok=True)
    files = {}
    def save(name, arr):
        p = os.path.join(out, name); _save_png(p, arr); files[name] = p
    brown, brown_dk = _srgb('#7A5536'), _srgb('#3E2A1A')
    # option 2: semi-realistic (256 px bark, 512 px cards, chunky leaves, soft veins)
    a, nm, _ = bark(256, brown * 1.05, brown_dk * 1.2, 11, detail=0.6); save('bark_semi.png', a)
    a, nm, _ = birch(256, 12, detail=0.6); save('birch_semi.png', a)
    save('leaf_semi.png', leaf_card(512, 21, n_leaves=5, leaf_len=0.40, width=0.42, vein=0.2))
    save('needle_semi.png', needle_card(512, 22, rows=18, needle_len=0.2, thick=0.012))
    # option 3: realistic (1024 px bark with normal maps, more, smaller, serrated leaves with colour variation)
    a, nm, _ = bark(1024, _srgb('#6B5643'), _srgb('#2A2119'), 31, detail=1.0); save('bark_real.png', a); save('bark_real_n.png', nm)
    a, nm, _ = birch(1024, 32, detail=1.0); save('birch_real.png', a); save('birch_real_n.png', nm)
    save('leaf_real.png', leaf_card(1024, 41, n_leaves=9, leaf_len=0.27, width=0.40, serrate=0.12, hue_var=0.10, vein=0.35))
    save('needle_real.png', needle_card(1024, 42, rows=40, needle_len=0.16, thick=0.0045, hue_var=0.06))
    # option 4: painterly (256 px, no normal maps)
    save('bark_paint.png', painted_bark(256, _srgb('#8A4E30'), _srgb('#4E2A1A'), _srgb('#B77548'), 51))
    save('birch_paint.png', painted_bark(256, _srgb('#E4DCC8'), _srgb('#B8AE98'), _srgb('#F6F0E2'), 52, birch_marks=True))
    return files

if __name__ == '__main__':
    import sys
    print(make_all(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'textures')))

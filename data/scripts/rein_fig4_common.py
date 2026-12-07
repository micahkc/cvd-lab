"""Shared helpers for digitizing Rein et al. 2024 Fig. 4 from the lossless PNG embedded in arXiv:2305.18331v4 (page 9).
The published ACS/PMC Figure 4 (nn4c02070_0004.jpg) is visually identical (same data, same layout); the arXiv v4 copy is
used because it is losslessly (Flate) compressed, so marker colors are exact."""
import numpy as np, colorsys
from PIL import Image

def load(path):
    return np.asarray(Image.open(path).convert('RGB')).astype(int)

def hsv(a):
    f = a / 255.0
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    mx = f.max(-1); mn = f.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rc = np.where(m, (mx - r) / np.where(m, d, 1), 0); gc = np.where(m, (mx - g) / np.where(m, d, 1), 0); bc = np.where(m, (mx - b) / np.where(m, d, 1), 0)
    h = np.where(r == mx, bc - gc, np.where(g == mx, 2.0 + rc - bc, 4.0 + gc - rc))
    h = (h / 6.0) % 1.0 * 360
    s = np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0)
    return h, s, mx

def runs(v):
    out = []; s = None
    for i, x in enumerate(v):
        if x and s is None: s = i
        if not x and s is not None: out.append((s, i - 1)); s = None
    if s is not None: out.append((s, len(v) - 1))
    return out

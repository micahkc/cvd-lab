"""Digitize Rein et al. 2024 Fig. 4a (radius growth rate vs pCH4/pH2, five temperatures) from the lossless PNG
embedded in arXiv:2305.18331v4 p.9 (identical to published Fig. 4 / PMC nn4c02070_0004.jpg).
Calibration (image px, from detected tick marks): x: 0 -> 82.9, slope 195.7 px per 1e-2 ; y: 0 -> 430.0, slope -86.25 px per um/s.
Markers are located by template matching against the legend symbols (same size as plot symbols); the data point is
taken as the centroid of the template (equals bbox centre for square/circle/diamond; 2/3 height for triangles, as
verified against x-error bars in panel b). Vertical error bars: symmetric cap pairs (same colour) around the centre.
Usage: python3 -I digitize_rein_fig4a.py fig.png out.csv
"""
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from rein_fig4_common import load, hsv, runs
a = load(sys.argv[1]); H, S, V = hsv(a)
X0, XS, Y0, YS = 82.9, 195.7, 430.0, -86.25
def hue_in(lo, hi): return (H >= lo) & (H < hi)
SER = [  # draw order (later on top); T, mask, legend bbox (rows, cols)
    (1368, hue_in(200, 216) & (S > 0.3), (81, 92, 96, 107)),
    (1399, hue_in(185, 200) & (S > 0.3), (115, 126, 96, 107)),
    (1416, hue_in(65, 95) & (S > 0.3), (146, 159, 94, 109)),
    (1433, hue_in(28, 48) & (S > 0.4), (184, 197, 95, 109)),
    (1456, (hue_in(0, 14) | hue_in(346, 361)) & (S > 0.45), (214, 230, 94, 109)),
]
white = (S < 0.06) & (V > 0.93)
NOM = [0, 0.18, 0.36, 0.54, 0.73, 0.91, 1.09, 1.27, 1.45, 1.63, 1.81, 2.17, 2.72]
out = open(sys.argv[2], 'w')
out.write('T_K,pCH4_pH2_nominal_1e-2,pCH4_pH2_digitized_1e-2,growth_rate_um_per_s,errbar_um_per_s,digitization_uncertainty_um_per_s,template_score,note\n')
for k, (T, m, (r0, r1, c0, c1)) in enumerate(SER):
    tm = m[r0:r1 + 1, c0:c1 + 1]
    ty, tx = np.nonzero(tm); cy, cx = ty.mean(), tx.mean()  # template centroid
    later = np.zeros_like(m)
    for _, m2, _ in SER[k + 1:]: later |= m2
    for r in NOM:
        xc = X0 + r * XS
        best = None
        for dx in range(-4, 5):
            for top in range(60, 470 - tm.shape[0]):
                left = int(round(xc - cx)) + dx
                win_m = m[top:top + tm.shape[0], left:left + tm.shape[1]]
                win_w = white[top:top + tm.shape[0], left:left + tm.shape[1]]
                sc = (win_m & tm).sum() - 1.5 * (win_w & tm).sum()
                if best is None or sc > best[0]: best = (sc, top, left)
        sc, top, left = best
        frac = sc / tm.sum()
        if frac < 0.45: continue  # no marker of this series at this ratio
        yc = top + cy; xcen = left + cx
        # symmetric error-bar caps: rows where the series colour spans >= 7 px around centre column
        col = int(round(xcen)); capw = m[:, col - 4:col + 5].sum(1) >= 7
        bar = ''
        ups = [y for y in range(int(yc) - 60, int(yc)) if capw[y] and not m[y - 2, col - 4:col + 5].all()]
        dns = [y for y in range(int(yc) + 1, int(yc) + 61) if capw[y] and not m[y + 2, col - 4:col + 5].all()]
        cands = [(abs((yc - u) - (d - yc)), (d - u) / 2) for u in ups for d in dns if (yc - u) > tm.shape[0] / 2 - 1 and (d - yc) > tm.shape[0] / 2 - 1]
        if cands:
            diff, half = min(cands)
            if diff <= 2.0: bar = '%.3f' % (half / -YS)
        note = 'partially occluded' if frac < 0.8 else ''
        out.write('%d,%.2f,%.3f,%.3f,%s,%.3f,%.2f,%s\n' % (T, r, (xcen - X0) / XS, (yc - Y0) / YS, bar, 0.02 if frac >= 0.8 else 0.05, frac, note))

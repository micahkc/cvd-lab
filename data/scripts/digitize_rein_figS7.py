"""Digitize selected, visually isolated traces of Rein et al. 2024 SI Figure S7 (effective radius vs time).
Source images: SI PDF page S7, two embedded JPX images (top/bottom halves), decoded with `pdfimages -png`,
stacked vertically (top 505 px + bottom 504 px; the y-axis scale is continuous across the seam).
Calibration (stacked px): y: 0.0 mm @ 915.5, 0.2 @ 670, 0.6 @ 178.5  ->  245.75 px per 0.2 mm (1 px = 0.814 um)
x: panel origins (t=0) at x = 106, 549, 992, 1435; 5 min tick at origin+277 (1 px = 0.01805 min = 1.08 s).
Usage: python3 -I digitize_rein_figS7.py top.png bottom.png out.csv
"""
import sys, numpy as np
sys.path.insert(0, __import__('os').path.dirname(__file__))
from rein_fig4_common import hsv
from PIL import Image
t = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int)
b = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
a = np.vstack([t, b]); H, S, V = hsv(a)
Y0, PXMM = 915.5, 245.75 / 0.2
ORIG = {'a': 106, 'b': 549, 'c': 992, 'd': 1435}; PXMIN = 277 / 5.0
GROUP = {'a': '0.18-0.54', 'b': '0.73-1.27', 'c': '1.45-1.63', 'd': '1.81-2.72'}
COL = {1456: lambda h, s, v: ((h < 12) | (h > 348)) & (s > 0.45) & (v > 0.8),
       1433: lambda h, s, v: (h > 38) & (h < 55) & (s > 0.6) & (v > 0.8),
       1416: lambda h, s, v: (h > 70) & (h < 95) & (s > 0.2) & (v > 0.6),
       1399: lambda h, s, v: (h > 188) & (h < 202) & (s > 0.3) & (v > 0.9),
       1368: lambda h, s, v: (h > 203) & (h < 216) & (s > 0.35) & (v > 0.65) & (v < 0.9)}
# trace id, panel, T [K], bounding box in stacked px (x0, x1, y0, y1) chosen by visual inspection to contain only that trace
TRACES = [
    ('S7a_1433K_top', 'a', 1433, 107, 382, 80, 155),
    ('S7a_1456K_flat', 'a', 1456, 107, 368, 215, 240),
    ('S7b_1433K_top', 'b', 1433, 550, 768, 145, 325),
    ('S7b_1456K_upper', 'b', 1456, 550, 708, 225, 362),
    ('S7c_1433K_left', 'c', 1433, 993, 1092, 260, 432),
    ('S7c_1399K', 'c', 1399, 1125, 1302, 555, 795),
    ('S7d_1399K', 'd', 1399, 1478, 1700, 580, 885),
]
out = open(sys.argv[3], 'w')
out.write('trace_id,figure_panel,T_K,pCH4_pH2_group_1e-2,time_min,R_eff_um,R_eff_reported_error_um,digitization_uncertainty_time_min,digitization_uncertainty_R_um\n')
for tid, p, T, x0, x1, y0, y1 in TRACES:
    m = COL[T](H[y0:y1, x0:x1], S[y0:y1, x0:x1], V[y0:y1, x0:x1])
    n = 0
    for xi in range(0, x1 - x0, 6):  # sample every 6 px (~6.5 s)
        ys = np.nonzero(m[:, xi])[0]
        if len(ys) < 2 or ys.max() - ys.min() > 12:  # skip empty / ambiguous columns (vertical jumps)
            continue
        yc = y0 + ys.mean(); xc = x0 + xi
        tmin = (xc - ORIG[p]) / PXMIN; R = (Y0 - yc) / PXMM * 1000
        out.write('%s,%s,%d,%s,%.3f,%.1f,4,0.02,2.5\n' % (tid, p, T, GROUP[p], tmin, R)); n += 1
    print(tid, n, 'points', file=sys.stderr)

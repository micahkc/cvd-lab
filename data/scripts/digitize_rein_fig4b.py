"""Digitize Rein et al. 2024 Fig. 4b (Arrhenius plot: radius growth rate vs 1/T for pCH4/pH2 = 0.18-1.81e-2)
from the lossless PNG embedded in arXiv:2305.18331v4 p.9 (same as published Fig. 4b).
Calibration from ticks: x: 6.8e-4 K^-1 @ 65 px, 7.4e-4 @ 671 px (1010 px per 1e-4); y: 0 @ 1314, 1 @ 1053.5, 2 @ 793 (260.5 px per um/s).
Each point carries a horizontal (1/T) error bar drawn through its centre; the row of that bar gives the data value.
Points are found as rows where blue(-ish) pixels (or the red fit curves that pass over them) fill both side windows
[c-22,c-10] and [c+10,c+22] around the temperature column c. Four points whose x-bar is hidden by red fit curves / the
zero line were located by visual inspection of 12x zoomed crops (listed in MANUAL). Ratio assignment: points at each T
sorted by rate, mapped to ascending pCH4/pH2 (monotonic at every T; checked against Fig. 4a and marker shapes;
1399 K has no 1.63e-2 point, consistent with Fig. 4a).
Vertical error bars: pair of caps (rows where >=13 of 15 px around c are blue) symmetric about the centre (|diff|<=2 px).
Usage: python3 -I digitize_rein_fig4b.py fig.png rein2024_fig4b_autodigitized.csv
"""
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from rein_fig4_common import load, hsv, runs
a = load(sys.argv[1]); H, S, V = hsv(a)
bl = (H > 185) & (H < 235) & (S > 0.04)
red = ((H < 15) | (H > 345)) & (S > 0.4)
Y0, YS = 1314.0, 260.5
RATIOS = [0.18, 0.36, 0.54, 0.73, 0.91, 1.09, 1.27, 1.45, 1.63, 1.81]
MANUAL = {1433: [1327.5, 1282.0], 1416: [1326.5], 1399: [1253.5]}  # px rows found visually (see docstring)
out = open(sys.argv[2], 'w')
out.write('T_nominal_K,invT_nominal_1e-4_per_K,invT_errbar_halfwidth_1e-4_per_K,pCH4_pH2_1e-2,growth_rate_um_per_s,errbar_um_per_s,digitization_uncertainty_um_per_s,method\n')
for T in (1456, 1433, 1416, 1399, 1368):
    c = int(round(65 + (1e4 / T - 6.8) * 1010))
    Lb = bl[:, c - 22:c - 9].mean(1); Rb = bl[:, c + 10:c + 23].mean(1)
    Lr = (bl | red)[:, c - 22:c - 9].mean(1); Rr = (bl | red)[:, c + 10:c + 23].mean(1)
    ok = (Lr > 0.85) & (Rr > 0.85) & (Lb > 0.25) & (Rb > 0.25); ok[:590] = False; ok[1388:] = False
    pts = [((r0 + r1) / 2, 'auto x-errorbar row') for r0, r1 in runs(ok)]
    pts += [(y, 'manual (zoomed crop)') for y in MANUAL.get(T, [])]
    pts.sort(key=lambda p: -p[0])  # ascending rate
    ratios = [r for r in RATIOS if not (T == 1399 and r == 1.63)]
    assert len(pts) == len(ratios), (T, len(pts))
    capw = (bl | red)[:, c - 7:c + 8].sum(1) >= 13
    capw &= bl[:, c - 7:c + 8].sum(1) >= 7
    caprows = [(r0 + r1) / 2 for r0, r1 in runs(capw)]
    for (y, meth), r in zip(pts, ratios):
        # x error bar extent on this row
        row = (bl | red)[int(round(y))]
        seg = [s for s in runs(row) if s[0] <= c - 10 and s[1] >= c + 10]
        xh = ''
        if seg:
            s0, s1 = seg[0]; xh = '%.4f' % ((s1 - s0) / 2 / 1010.0)
        ups = [u for u in caprows if 7 < y - u < 80]; dns = [d for d in caprows if 7 < d - y < 80]
        cands = sorted((abs((y - u) - (d - y)), (d - u) / 2) for u in ups for d in dns)
        eb = '%.3f' % (cands[0][1] / YS) if cands and cands[0][0] <= 2 else ''
        out.write('%d,%.4f,%s,%.2f,%.3f,%s,%.3f,%s\n' % (T, 1e4 / T, xh, r, (Y0 - y) / YS, eb, 0.006 if meth.startswith('auto') else 0.01, meth))

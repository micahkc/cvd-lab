"""Digitize Rein et al. 2024 SI Figure S10 (Arrhenius plot of linear etching rate at pCH4 = 0).
Image: SI PDF page S8, embedded JPX decoded with pdfimages -png (1006x755).
x calibration from ticks: 6.8e-4 K^-1 @ 192.5 px, 7.4e-4 @ 978.5 px (262 px per 0.2e-4).
y axis is logarithmic. Tick marks: labelled majors at 17.5 px ('0.40') and 335.5 px ('0.15') with 8 equally-valued minor
ticks between; the minor-tick positions fit a log axis whose major ratio is exactly e (0.40 -> 0.40/e = 0.147, printed
as '0.15'; residual <=2 px for all 17 minor ticks). Alternative reading (0.15 exact) changes values by <=2.4%.
Both readings are output; the ln-axis reading is the primary column.
Usage: python3 -I digitize_rein_figS10.py img.png out.csv
"""
import sys, os, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from rein_fig4_common import load, hsv, runs
a = load(sys.argv[1]); H, S, V = hsv(a)
bl = (H > 190) & (H < 225) & (S > 0.2)
def x2inv(x): return 6.8 + (x - 192.5) / 262.0 * 0.2
def y2v_ln(y): return 0.40 * math.exp(-(y - 17.5) / 318.0)
def y2v_log10(y): return 0.40 * 10 ** (-(y - 17.5) / (318.0 / math.log10(0.40 / 0.15)))
out = open(sys.argv[2], 'w')
out.write('T_nominal_K,invT_digitized_1e-4_per_K,invT_errbar_halfwidth_1e-4_per_K,etch_rate_um_per_s,etch_rate_alt_reading_um_per_s,etch_rate_errbar_um_per_s,digitization_uncertainty_um_per_s\n')
for T in (1456, 1433, 1416, 1399, 1368):
    c = int(round(192.5 + (1e4 / T - 6.8) / 0.2 * 262.0))
    wide = bl[:, c - 12:c + 13].sum(1) >= 18          # square top/bottom edges
    edges = [r for r in runs(wide) if 20 < r[0] < 640]
    # pick the pair of edges ~20 px apart closest to x-bar row
    L = bl[:, c - 28:c - 16].mean(1); R = bl[:, c + 17:c + 29].mean(1)
    xr = [r for r in runs((L > 0.6) & (R > 0.6))][0]; ybar = (xr[0] + xr[1]) / 2
    top = max(e for e in edges if e[1] < ybar); bot = min(e for e in edges if e[0] > ybar)
    ysq = ((top[0] + top[1]) / 2 + (bot[0] + bot[1]) / 2) / 2
    yc = ybar  # x-error-bar row = data y (square edge can be hidden by the red fit line)
    # x error bar extent along the bar row
    row = bl[int(round(ybar))]; segs = runs(row)
    xl = min(s0 for s0, s1 in segs if s0 > c - 60); xh = max(s1 for s0, s1 in segs if s1 < c + 60)
    xcen = (xl + xh) / 2; xhalf = (xh - xl) / 2 / 262.0 * 0.2
    # inner caps (short horizontal lines inside the square)
    inner = bl[:, c - 4:c + 5].sum(1) >= 7
    caps = [((r0 + r1) / 2) for r0, r1 in runs(inner) if top[1] < r0 and r1 < bot[0] and abs((r0 + r1) / 2 - yc) > 1]
    eb = ''
    up = [y for y in caps if y < yc]; dn = [y for y in caps if y > yc]
    if up and dn:
        u = max(up); d = min(dn); eb = '%.4f' % ((y2v_ln(u) - y2v_ln(d)) / 2)
    v = y2v_ln(yc)
    out.write('%d,%.4f,%.4f,%.4f,%.4f,%s,%.4f\n' % (T, x2inv(xcen), xhalf, v, y2v_log10(yc), eb, v * 1.0 / 318.0 * 1.5))  # 1.5 px
    print(T, 'center px', xcen, yc, 'ybar', ybar, file=sys.stderr)

"""Extract Li et al. arXiv:1010.3903 Fig. (page 6, 'Figure 1' of methods) from vector PDF paths.
Usage: mutool draw -F trace -o trace.xml arxiv_1010.3903_eprint.pdf 6 ; python3 -I this.py trace.xml out.csv
Device coords from mutool trace (y down). Axis calibration from tick strokes:
  x: 0 min @ 206.22, 100 min @ 437.94 ; y: 0 um @ 277.14, 150 um @ 99.90
Legend (by text position): blue (0 0 1) = CH4 0.2 sccm, red (1 0 0) = CH4 0.7 sccm.
"""
import re, sys
X0, X1, Y0, Y1 = 206.22, 437.94, 277.14, 99.90
def xv(x): return (x - X0) / (X1 - X0) * 100.0
def yv(y): return (Y0 - y) / (Y0 - Y1) * 150.0
s = open(sys.argv[1]).read()
series = {'0 0 1': 0.2, '1 0 0': 0.7}
pts = {k: [] for k in series}; caps = {k: [] for k in series}
for m in re.finditer(r'<(stroke_path|fill_path)([^>]*)>(.*?)</\1>', s, re.S):
    kind, attr, body = m.groups()
    col = re.search(r'color="([^"]*)"', attr).group(1)
    if col not in series: continue
    a, b, c, d, e, f = map(float, re.search(r'transform="([^"]*)"', attr).group(1).split())
    xy = [tuple(map(float, re.findall(r'"([^"]*)"', p))) for p in re.findall(r'<(?:moveto|lineto)([^/]*)/>', body)]
    dev = [(a*x + c*y + e, b*x + d*y + f) for x, y in xy]
    if kind == 'fill_path' and len(dev) == 4:
        cx = sum(p[0] for p in dev)/4; cy = sum(p[1] for p in dev)/4
        if 340 < cx < 350 and 200 < cy < 225: continue  # legend marker
        pts[col].append((cx, cy))
    elif kind == 'stroke_path' and len(dev) == 2 and abs(dev[0][1]-dev[1][1]) < 1e-6 and abs(abs(dev[1][0]-dev[0][0]) - 3.42) < 0.05:
        caps[col].append(((dev[0][0]+dev[1][0])/2, dev[0][1]))
out = open(sys.argv[2], 'w')
out.write('ch4_flow_sccm,time_min,branch_length_um,branch_length_err_lo_um,branch_length_err_hi_um,domain_size_approx_um_2x_branch,digitization_uncertainty_time_min,digitization_uncertainty_length_um\n')
for col, flow in series.items():
    for cx, cy in sorted(pts[col]):
        cs = sorted(cy2 for cx2, cy2 in caps[col] if abs(cx2 - cx) < 1.0)
        lo = hi = ''
        if len(cs) == 2:
            hi = '%.2f' % (yv(cs[0]) - yv(cy)); lo = '%.2f' % (yv(cy) - yv(cs[1]))
        # vector coordinates have 0.01-0.06 pt rounding; 1 pt = 0.43 min, 0.85 um
        out.write('%.1f,%.2f,%.2f,%s,%s,%.1f,%.2f,%.2f\n' % (flow, xv(cx), yv(cy), lo, hi, 2 * yv(cy), 0.05, 0.1))

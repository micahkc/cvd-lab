"""Rein et al. 2024 SI Figure S1 (radius growth rate vs pH2). Image: SI p.S3 embedded JPX -> pdfimages -png (947x675).
Calibration from ticks: x: 0 mbar @ 141, 3 mbar per 124.3 px (ticks 389/513.5/637.5/762/886 = 6/9/12/15/18 mbar);
y: 0 um/s @ 547.5, 22.85 px per um/s (ticks 547.5/456/364.5/273 = 0/4/8/12).
Pixel positions below were measured with colour masks + scipy.ndimage.label (marker body rows and error-bar cap rows);
centre = midpoint of the two error-bar caps (equals marker-body centre within 0.5 px where both visible).
Only the isolated low-pH2 points (5.2, 9.65, 14 mbar) are digitized; the dense cluster at 16-18 mbar is the same data as Fig. 4a.
Usage: python3 -I digitize_rein_figS1.py out.csv
"""
import sys
X0, XS, Y0, YS = 141.0, 124.3 / 3, 547.5, 22.85
# (T, x_px, y_centre_px, cap_top_px, cap_bottom_px)  -- None caps = bar hidden inside marker
P = [(1368, 355.5, 456.0, 445.0, 467.0), (1368, 540.5, 426.25, 411.5, 441.0), (1368, 718.5, 499.0, None, None),
     (1416, 355.5, 364.75, 343.0, 386.5), (1416, 540.5, 301.0, 272.0, 330.0), (1416, 719.5, 387.5, 367.5, 407.5),
     (1456, 356.0, 200.5, 158.5, 242.5), (1456, 541.0, 82.0, 26.0, 138.0), (1456, 719.5, 182.25, 138.0, 226.5),
     (1456, 141.5, 548.0, None, None)]
o = open(sys.argv[1], 'w')
o.write('T_K,pH2_mbar,growth_rate_um_per_s,errbar_um_per_s,digitization_uncertainty_pH2_mbar,digitization_uncertainty_um_per_s,note\n')
for T, x, y, ct, cb in P:
    eb = '%.2f' % ((cb - ct) / 2 / YS) if ct is not None else ''
    note = 'pCH4/pH2 = 0.19 stated in SI text for the maximum at 9.65 mbar' if abs((x - X0) / XS - 9.65) < 0.1 else ''
    if x < 150: note = 'pH2 = 0 (no H2); other temperatures overlap at ~0'
    o.write('%d,%.2f,%.2f,%s,0.05,0.05,%s\n' % (T, (x - X0) / XS, (Y0 - y) / YS, eb, note))

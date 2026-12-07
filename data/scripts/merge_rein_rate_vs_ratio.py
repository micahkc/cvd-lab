"""Merge Fig. 4a (autodigitized), Fig. 4b (Arrhenius panel; 3x finer y-scale) and Fig. S10 (pure etching) into
rein2024_rate_vs_ratio.csv. Priority: ratio 0 -> Fig. S10 (sign made negative: etching), 0.18-1.81 -> Fig. 4b,
2.17 and 2.72 -> Fig. 4a. Fig. 4a values kept as a cross-check column. Error bars: Fig. 4b auto value is marked
'cross-checked' when Fig. 4a gives an independent value within 0.02 um/s, otherwise 'unverified (overlapping bars)'.
Manual 2.17e-2 error bars measured from cap rows in Fig. 4a (see PROVENANCE.md).
Usage (from data/): python3 -I scripts/merge_rein_rate_vs_ratio.py
"""
import csv
PH2 = 18.18  # mbar, default H2 partial pressure stated in SI (200 sccm Ar + 20 sccm H2 at 200 mbar)
A = {(int(r['T_K']), float(r['pCH4_pH2_nominal_1e-2'])): r for r in csv.DictReader(open('rein2024_fig4a_autodigitized.csv'))}
B = {(int(r['T_nominal_K']), float(r['pCH4_pH2_1e-2'])): r for r in csv.DictReader(open('rein2024_fig4b_autodigitized.csv'))}
E = {int(r['T_nominal_K']): r for r in csv.DictReader(open('rein2024_etching_arrhenius_figS10.csv'))}
MAN = {(1456, 2.17): ('1.267', 'manual cap rows (Fig. 4a)'), (1416, 2.17): ('1.270', 'manual cap rows (Fig. 4a)'),
       (1433, 2.17): ('0.722', 'manual; upper half only (lower cap hidden)')}
fo = open('rein2024_rate_vs_ratio.csv', 'w', newline='')
out = csv.writer(fo)
out.writerow(['T_K', 'pCH4_pH2_1e-2', 'pCH4_mbar_assuming_pH2_18.18mbar', 'growth_rate_um_per_s', 'errbar_um_per_s', 'errbar_status',
              'digitization_uncertainty_um_per_s', 'source', 'crosscheck_fig4a_um_per_s'])
for T in (1368, 1399, 1416, 1433, 1456):
    for r in [0, 0.18, 0.36, 0.54, 0.73, 0.91, 1.09, 1.27, 1.45, 1.63, 1.81, 2.17, 2.72]:
        a = A.get((T, r)); xa = a['growth_rate_um_per_s'] if a else ''
        if r == 0:
            e = E[T]; row = [-float(e['etch_rate_um_per_s']), e['etch_rate_errbar_um_per_s'] or '', 'smaller than marker (not resolved)',
                             e['digitization_uncertainty_um_per_s'], 'Fig. S10 (etch rate; sign set negative)']
        elif r <= 1.81:
            b = B.get((T, r))
            if b is None: continue
            eb = b['errbar_um_per_s']; st = ''
            if eb:
                st = 'cross-checked vs Fig.4a' if (a and a['errbar_um_per_s'] and abs(float(a['errbar_um_per_s']) - float(eb)) <= 0.02) else 'unverified (overlapping bars)'
            elif a and a['errbar_um_per_s']:
                eb, st = a['errbar_um_per_s'], 'from Fig.4a only (unverified)'
            else:
                st = 'not extracted'
            row = [float(b['growth_rate_um_per_s']), eb, st, b['digitization_uncertainty_um_per_s'], 'Fig. 4b (' + b['method'] + ')']
        else:
            if a is None: continue
            eb, st = MAN.get((T, r), (a['errbar_um_per_s'], 'auto symmetric caps (Fig.4a)' if a['errbar_um_per_s'] else 'not extracted'))
            row = [float(a['growth_rate_um_per_s']), eb, st, a['digitization_uncertainty_um_per_s'], 'Fig. 4a (template match)']
        out.writerow([T, '%.2f' % r, '%.4f' % (r * 1e-2 * PH2), '%.3f' % row[0]] + row[1:] + [xa])

fo.close()

# Arrhenius table (Fig. 4b points) with error-bar status, plus the pure-etching points of Fig. S10
STAT = {(int(r[0]), float(r[1])): r for r in csv.reader(open('rein2024_rate_vs_ratio.csv')) if r[0] != 'T_K'}
w = csv.writer(open('rein2024_arrhenius.csv', 'w', newline=''))
w.writerow(['T_K', 'invT_1e-4_per_K', 'invT_errbar_halfwidth_1e-4_per_K', 'pCH4_pH2_1e-2', 'growth_rate_um_per_s', 'errbar_um_per_s',
            'errbar_status', 'digitization_uncertainty_um_per_s', 'source'])
for (T, r), b in sorted(B.items()):
    s = STAT[(T, r)]
    w.writerow([T, b['invT_nominal_1e-4_per_K'], b['invT_errbar_halfwidth_1e-4_per_K'], '%.2f' % r, b['growth_rate_um_per_s'], s[4], s[5],
                b['digitization_uncertainty_um_per_s'], 'Fig. 4b (' + b['method'] + ')'])
for T, e in sorted(E.items()):
    w.writerow([T, '%.4f' % (1e4 / T), e['invT_errbar_halfwidth_1e-4_per_K'], '0.00', '%.4f' % -float(e['etch_rate_um_per_s']), '',
                'smaller than marker (not resolved)', e['digitization_uncertainty_um_per_s'], 'Fig. S10 (pure etching; sign set negative)'])

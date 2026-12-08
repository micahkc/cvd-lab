# Twin vs. Reality

Compiler @cognipilot/rumoca 0.10.3 (bc93cff7f7a4). Models SHA-256 bd25ffcc51fddc30…

## Rein et al. 2024: growth rate on liquid Cu (component test of the kinetics)

Data SHA-256 9171d6aecb523e03…. Calibration: 1368, 1416, 1456 K (38 points). Held out: 1399, 1433 K (24 points). Uncertainty: max(0.05 µm/s, digitization) for Fig. 4 points; 2 % of the rate for the Fig. S10 etching points (their error bars lie inside the markers).

| Model | RMS error, calibration (µm/s) | RMS error, held out (µm/s) | Notes |
|---|---:|---:|---|
| DFT prior | 0.161 | 0.160 | DFT/ML-potential barriers (Rein SI Table S3); 1 anchor point + reported zero-growth ratio; no saturation |
| Calibrated | 0.102 | 0.124 | Two energies, two prefactors and the saturation ratio fitted by Adam (pullback gradient) at 1368/1416/1456 K |
| Calibrated, linear law (ablation) | 0.124 | 0.113 | Same fit with the saturation ratio pinned at 1000 (no saturation) |

| Quantity | Model | Experiment | Error | Role |
|---|---:|---:|---:|---|
| Growth activation energy E_gr [eV] | 1.840 | 1.9 ± 0.3 | -0.060 | derived from the calibrated fit; the paper value is its own fit to the same data |
| Etching activation energy E_et [eV] | 2.022 | 2 ± 0.1 | +0.022 | derived (Ev + Eeq); not a fit target |

Fitted saturation ratio r_s = 0.130 (CH₄/H₂). The saturation term lowers the calibration error; it does not lower the held-out error, which is limited by scatter between temperatures in the Fig. 4a points (at 1433 K the rate jumps between ratios 1.81 and 2.17×10⁻² while 1456 K levels off). Weighting the etching points by their stated error bars is what brings E_et to the paper's value; with the earlier 0.05 µm/s floor on those points the fit gave 2.80 eV.

## Li et al. 2010: domain size on solid Cu (the twin's regime)

Data SHA-256 c2522d456cf333aa…. 1035 C, P_CH4 = 30 mTorr; pH2 not stated, swept within the total-pressure bound (< 50 mTorr). Calibration: CH4 0.2 sccm (6 points); held out: CH4 0.7 sccm (4 points). y = 2 × average branch length (the paper's approximate domain size).

| Model | RMS, 0.2 sccm (µm) | RMS, 0.7 sccm held out (µm) | Assumption |
|---|---:|---:|---|
| Experimental prior | 84.849 | 82.419 | pH₂ = 1.5 Pa |
| Calibrated (edge velocity, nucleation, saturation density) | 5.914 | 89.568 | pH₂ = 1.5 Pa |
| Calibrated, pH₂ band 0.3–2.7 Pa | 5.914–6.152 | 88.644–89.666 | H₂ not stated; total < 50 mTorr |

Calibrated edge velocity 3.388 µm/min, saturation density 22.919 /mm². Held-out miss: Li held P_CH₄ fixed and changed only the CH₄ flow; the kinetics see partial pressures, so both flows get the same prediction. The faster 0.7 sccm growth is a supply effect inside the Cu enclosure, outside the model.

Gradient check (pullback vs central differences, max relative error): rate loss 6.1e-9, recipe objective 6.4e-11, Li domain-size loss 5.5e-8.

# Recipe design: physics-march optimizer verified in the full twin

Goal: coverage 99.00 %, mean domain diameter 200 µm, shortest growth. Limits: growth T ≤ 1060 °C, CH₄ 0.05–10 sccm, growth 2–240 min; H₂ 10 sccm, 50 Pa. Kinetics: experimental prior (placeholder prefactors).

| Pass | Optimizer targets | Recipe found | Predicted (kinetics march) | Full twin | Foil T in growth |
|---|---|---|---|---|---:|
| 1 | 99.00 %, 200.0 µm | 1060 °C, CH₄ 0.497 sccm, 57.2 min | 99.24 %, 200.3 µm | 98.33 %, 193.0 µm | 1052.8 °C |
| 2 | 99.44 %, 207.2 µm | 1060 °C, CH₄ 0.413 sccm, 74.3 min | 99.45 %, 207.2 µm | 98.71 %, 200.0 µm | 1052.9 °C |
| 3 | 99.59 %, 207.2 µm | 1060 °C, CH₄ 0.414 sccm, 76.1 min | 99.59 %, 207.2 µm | 98.99 %, 200.1 µm | 1052.9 °C |

Goal met in the full twin (coverage within 0.1 points, domain size within 1 %).

# Surrogate: ensemble of 5 networks trained on full-twin runs

Data: 299 twin runs on Halton recipes (growth T 950–1060 °C, CH₄ 0.05–10 sccm, H₂ 10–40 sccm, growth 2–240 min), every 5th held out. Each network is 4-12-12-2 tanh, trained by Adam in Modelica (2000 iterations) on its bootstrap sample.

| Split | Runs | Coverage RMSE (points) | Coverage R² | Domain size, median rel. error (runs that grew) | log domain size R² |
|---|---:|---:|---:|---:|---:|
| Training | 239 | 0.88 | 0.9996 | 1.2 % (165) | 0.999 |
| Held out | 60 | 2.87 | 0.9957 | 4.5 % (50) | 0.958 |

Training length and learning rate were chosen on a validation split of the training runs (every 4th), never on the held-out runs (lowest validation coverage RMSE; the cheapest configuration within 0.05 points of it is chosen): 2000 it, lr 0.02: 2.68; 2000 it, lr 0.03: 2.35; 4000 it, lr 0.01: 2.76; 4000 it, lr 0.02: 2.77; 4000 it, lr 0.03: 2.32; 8000 it, lr 0.01: 3.03 (validation coverage RMSE, points). Chosen: 2000 iterations, lr 0.03.

Targets set before the first run were coverage RMSE < 1 point and domain-size error < 5 %. Held out: the domain-size target is met; the coverage target is missed (2.9 points: the largest errors sit on the steep coverage edge, where a few minutes of growth move coverage by tens of points).

# Active learning: best verified recipe vs. number of twin runs

Goal: coverage 99.00 %, domain 200 µm, shortest growth; budget 20 new twin runs; the recipe space above (H₂ is a design variable here). Every recipe counted was run in the full twin. Random sampling and cold-start active learning use 5 fixed seeds.

| Strategy | Twin runs to first recipe meeting the goal (per seed) | Median | Best growth time after 20 runs (per seed) |
|---|---|---:|---|
| Random sampling | 17, –, 1, –, – | – | 192.4 min, not met, 192.4 min, not met, not met |
| Active learning, cold start (5 random, then surrogate) | 13, 14, 11, 7, 15 | 13 | 116.3 min, 157.5 min, 157.5 min, 226.5 min, 116.3 min |
| Active learning, reusing the 299 stored runs | 0 | 0 | 116.3 min |
| Physics-march optimizer (reference, H₂ fixed at 10 sccm) | 3 | 3 | 76.1 min |

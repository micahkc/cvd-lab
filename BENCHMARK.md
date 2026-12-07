# Twin vs. Reality: Rein et al. 2024 growth kinetics

Compiler @cognipilot/rumoca 0.10.3 (bc93cff7f7a4). Data SHA-256 9171d6aecb523e03…, models e527b70808bbc1b0…

Calibration: 1368, 1416, 1456 K (38 points). Held out: 1399, 1433 K (24 points).

| Model | RMS error, calibration (µm/s) | RMS error, held out (µm/s) | Notes |
|---|---:|---:|---|
| Physics prior | 0.161 | 0.160 | DFT/ML-potential barriers (Rein SI Table S3); 1 anchor point + reported zero-growth ratio |
| Calibrated | 0.122 | 0.113 | Ev, Eeq and two prefactors fitted by Adam (pullback gradient) at 1368/1416/1456 K |
| Hybrid | 0.026 | 0.113 | Calibrated physics + 6-unit residual network trained by Adam on the same points |

| Quantity | Model | Experiment | Error | Role |
|---|---:|---:|---:|---|
| Growth activation energy E_gr [eV] | 1.925 | 1.9 ± 0.3 | +0.025 | derived from the calibrated fit; the paper value is its own fit to the same data |
| Etching activation energy E_et [eV] | 2.797 | 2 ± 0.1 | +0.797 | derived (Ev + Eeq); miss: the linear law trades etching accuracy for the high-ratio saturation |

Gradient check (pullback vs central differences, max relative error): rate loss 5.4e-10, hybrid loss 1.5e-9, recipe objective 1.8e-10.

# Recipe design: optimizer verified in the full twin

Goal: coverage 99.00 %, mean domain diameter 200 µm, shortest growth. Default limits: growth T ≤ 1060 °C, CH₄ 0.05–10 sccm, growth 2–240 min; H₂ 10 sccm, 50 Pa. Kinetics: physics prior (placeholder prefactors).

| Pass | Optimizer targets | Recipe found | Predicted (kinetics march) | Full twin | Foil T in growth |
|---|---|---|---|---|---:|
| 1 | 99.00 %, 200.0 µm | 1060 °C, CH₄ 0.497 sccm, 55.6 min | 99.01 %, 200.0 µm | 97.93 %, 192.7 µm | 1052.8 °C |
| 2 | 99.58 %, 207.6 µm | 1060 °C, CH₄ 0.410 sccm, 77.0 min | 99.58 %, 207.6 µm | 98.97 %, 200.5 µm | 1052.9 °C |

Goal met in the full twin (coverage within 0.1 points, domain size within 1 %).

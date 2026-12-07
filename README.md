# CVD Lab

A browser-native digital twin of a three-zone CVD tube furnace growing graphene on copper. The plant, controllers, kinetics, fit losses (with their reverse-mode pullbacks), the residual neural network, the Adam optimizer and the recipe optimizer are all Modelica. Rumoca compiles them in the page, so there is nothing to install. The twin is checked against published measurements, and the error table includes the misses.

**Run it live: https://micahkc.github.io/cvd-lab/** (Chrome, Edge or Firefox; the first run compiles the models in the page and takes a few seconds).

## Run it

```sh
npm install
npm run dev          # builds the model bundle, serves on :5173
npm run build        # static site in dist/ (GitHub Pages ready, relative base)
npm test             # model assertions, gradient checks, validation band, recipe design loop (headless, same WASM compiler)
node scripts/design-recipe.mjs   # the recipe design loop headless
npm run benchmark -- --md BENCHMARK.md --json benchmark.json
```

Headless runs use the same `@cognipilot/rumoca` 0.10.3 WebAssembly build as the browser (`scripts/rumoca-node.mjs`). `node scripts/run.mjs CVDLab.Examples.StandardRecipe 9000 60 coverage foilT` simulates any model from the command line.

## What is in the page

- **Furnace.**
  - Recipe, zone offsets and heater health, with the kinetics set to the physics prior or to the Rein-calibrated values.
  - Run compiles the Modelica workspace and streams the 2.6 h process into a 3D view: zones glow by hot-face temperature, gas flows, and the foil turns from copper to graphene grey as coverage rises.
  - Charts: zone thermocouples against setpoint, heater power, coverage, domain size, partial pressures and foil temperature.
  - Cost: about 5 s to compile and 9 s to run in Chrome.
- **Twin vs. Reality.** Rein et al. 2024, with lateral growth rate against CH₄/H₂ at five temperatures.
  - Calibration uses 1368, 1416 and 1456 K; 1399 and 1433 K are held out.
  - Three variants are shown in small multiples, each with an ONRT-style error table, the loss history and a provenance drawer that lists the file hashes.
  - **Calibrate** and **Calibrate + train hybrid** run Adam in Modelica in the page (1,900 iterations in about 1.5 s).
  - "Use calibrated kinetics in the furnace" passes the fitted θ to the twin.
- **Recipe design.**
  - Set a coverage and domain-size goal and limits; **Design recipe** finds the shortest growth (temperature, CH₄ flow, time).
  - The optimizer is `CVDLab.Design.OptimizeRecipe`: the growth kinetics marched over the growth time, a hand-written reverse-mode gradient through that march, and Adam from eight Halton starts (1,500 iterations, about 3–4 s).
  - Each proposed recipe then runs through the full furnace twin. When the twin falls short, the next pass moves the optimizer's targets by the shortfall (modifier adaptation). The default goal (99 %, 200 µm) is met on pass 2.
  - **Load into the furnace** copies the recipe to the Furnace tab and runs it.
- **Modelica.**
  - Every file is editable in Monaco, with Rumoca diagnostics.
  - Edits apply to both tabs.
  - Projects can be saved in the browser or exported and imported as JSON.

## Results (headless benchmark, `BENCHMARK.md`)

| Model | RMS, calibration (µm/s) | RMS, held out (µm/s) |
|---|---:|---:|
| Physics prior: DFT/ML-potential barriers (1.51 / 1.87 eV), one anchor point | 0.161 | 0.160 |
| Calibrated (4 physical parameters, Adam + Modelica pullback) | 0.122 | 0.113 |
| Hybrid (calibrated + 6-unit residual network) | 0.026 | 0.113 |

- The calibrated growth activation energy is **1.93 eV**; the paper reports 1.9 ± 0.3 eV.
- **Miss:** the implied etching energy is 2.8 eV against the paper's 2.0 ± 0.1 eV. The linear rate law spends its freedom on the saturation above a ratio of 1.8×10⁻².
- **Miss:** the hybrid fits the calibration temperatures closely but does not improve the held-out ones. With three training temperatures, the network learns detail it cannot interpolate. Its hyperparameters were not tuned on the held-out set.
- The pullbacks match central differences to 5e-10 (rate loss), 1.5e-9 (hybrid loss) and 1.8e-10 (recipe objective, through the 400-step growth march).

Recipe design (default goal: 99 % coverage, 200 µm domains, shortest growth; physics-prior kinetics):

| Pass | Recipe found | Predicted by the optimizer | Full twin |
|---|---|---|---|
| 1 | 1060 °C, CH₄ 0.50 sccm, 55.6 min | 99.01 %, 200.0 µm | 97.93 %, 192.7 µm |
| 2 (targets corrected) | 1060 °C, CH₄ 0.41 sccm, 77.0 min | 99.58 %, 207.6 µm | **98.97 %, 200.5 µm** |

- The optimizer's prediction misses the full twin by about 1 point and 4 % on pass 1, because it assumes the foil sits at the setpoint and sees the feed composition. In the twin, the foil runs 7 K below setpoint, the upstream edge is cooler, and CH₄ is consumed along the tube. One correction pass closes the gap.
- The trade-off the optimizer works with: hotter is faster with fewer nuclei, so the temperature sits at its limit; more CH₄ grows faster but nucleates more, smaller domains, so the CH₄ flow is set by the domain-size goal.
- The kinetic prefactors are placeholders, so this is the right recipe for this twin, not yet for a real furnace.

## Model (models/CVDLab)

| Package | Contents |
|---|---|
| `Furnace` | `TubeFurnace`: method of lines; per cell a heater hot face, quartz wall and insulation; radiation along the bore; end losses; an energy-balance output. `Substrate`: quasi-steady foil |
| `Gas` | MFCs and a quasi-steady plug flow of CH₄/H₂/Ar, with wall heat exchange and carbon uptake |
| `Kinetics` | Arrhenius edge velocity against an H₂-etching equilibrium, nucleation with capture saturation, extended-moment KJMA coverage, and a parameter vector θ with a source on every entry |
| `Control` | `ZonePI` (event-free, used by the plant), `ZonePID` (sampled, for embedded export), `HeaterZone`, `RecipeSequencer` |
| `Learning` | `rateLoss` and `hybridLoss` with hand-written reverse sweeps, the residual network, `adamStep` |
| `Design` | `growthRates` and `growthRollout` (the growth kinetics at constant conditions, each with its pullback), `recipeObjective`, Halton starts, `OptimizeRecipe` |
| `Validation` | `ValidateKinetics` (prior / calibrated / hybrid, scored on the held-out split), `GradientCheck` (every pullback), `RolloutCheck` (the optimizer's march against the continuous growth model), and the generated `Rein2024` data package (carries the CSV's SHA-256) |
| `Examples` | `TubeCVD`, `StandardRecipe`, `ColdZoneFailure` |

Modeling choices:
- The foil (0.2 J/K per cell, ~1 s time constant), the MFCs (~1 s) and the gas residence time (milliseconds) are far faster than the recipe (hours), so they are quasi-steady. That keeps the integration steps large.
- Net etching stops growth but does not shrink domains.
- The saturation domain density rises with carbon supersaturation as (S − 1)^(1/3), the capture-theory exponent for a critical nucleus of one. Its prefactor is set so the standard recipe is unchanged (about 60 domains/mm²). Without this term, CH₄ flow would not affect domain size, and the optimizer would have no trade-off to work with.
- Twin defaults for solid-Cu LPCVD use Rein's barriers, with prefactors marked **placeholder**.

## Data (data/, see PROVENANCE.md)

- **Rein et al. 2024** (ACS Nano 18, 12503; CC-BY): Fig. 4 and Fig. S10, digitized; also radius vs time (S7), H₂ dependence (S1) and the DFT/ML barriers.
- **Li et al. 2010** (arXiv:1010.3903): domain size vs time, extracted exactly from vector paths. It is not replayed because the arXiv version does not state the H₂ flow.
- Uncertainty in the fit is max(0.05 µm/s, digitization), because the paper's error bars are not all recoverable.

## Not done yet (from the plan)

- Gr-ResQ comparison (5b)
- furnace-log comparison (5c) and the synthetic hidden furnace
- growth-rate surrogate trained against the detailed kinetics
- eFMI/FMU export
- WebGPU training
- DynaCert certificate
- Playwright tests in the repo (the browser was checked by a script during development)

## Rumoca issues met

See `COMPILER-ISSUES.md`. Each issue has a minimal repro and the workaround used here.

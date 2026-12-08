# Rumoca issues found while building CVD Lab

All of these were seen with `@cognipilot/rumoca` 0.10.3 (commit bc93cff7f7a4), in WASM and in Node. Each entry gives a minimal repro and the workaround CVD Lab uses.

## 1. `Rumoca.Optimization.boxMinimize` cannot be used: redeclared objective

```modelica
function quad
  extends Lib.Optimization.boxMinimize(redeclare function evaluate = crit);
  function crit input Real x[:], context[:]; output Real f, g[size(x,1)]; algorithm ... end crit;
end quad;
model T parameter Real xs[3](each fixed=false); initial equation (xs, f) = quad(...); end T;
```
Error: `Flatten: invalid call of function Lib.quad.crit: input x has no argument and no default`.

**Workaround:** Adam written as a sampled update (`Learning.adamStep` inside `when sample()`), following Ocean Web's `DiverOptimizer`.

**Status (upstream main 8a4f7cdd5):** partly fixed on branch `fix-replaceable-function-redeclare-binding` (commit 91247c182, local only).
- Flatten passed the `redeclare` modifier to every call as a named argument, and inherited calls kept the base's `evaluate`. Both are fixed, so a redeclared objective now flattens and simulates.
- Still open: the library `boxMinimize` then stops on 2b below.
- Still open: base and extender in the same package, called as `P.quad(...)`, fails with `EF025 multiple exact exposures`.

## 2. Control flow inside function algorithms

- `break` in a `for` loop gives `ToDae: unsupported Flat semantic owner function statement`.
- A `while` loop whose bound is not known at translation time is rejected. This is by design, but it rules out an iteration budget passed in as an input.
- A variable assigned on only some branches of an `if` inside a loop gives `function conditional ... reads trial, which only some branches define`, even when every path that reads it assigns it first.
- After every local is initialized: `Simulation error: function conditional projection has no executed source statement`.
- A nested `for` → `if` → function-call pattern gives `missing function loop initial value definition for identity 5`.

Repro: the `boxMinimize` algorithm body, copied into a non-replaceable function (`scratch/probe4` pattern).

**Status on upstream main 8a4f7cdd5:**
- **Already fixed upstream:** `break` (#677), the "no executed source statement" error, and the nested `for` → `if` → call case.
- **Still open: a variable assigned in a loop that may `break`, then read after the loop.** Example: `trial` in `boxMinimize`.
  - Loop-exit lowering guards every statement with `if not broken`, so the definedness check cannot see that the first pass always assigns it.
  - SPEC_0022 FUNC-024 currently says such a use is rejected.
  - Fixing it needs a design decision: either change the definedness rule (and FUNC-024), or change the loop lowering.
- **New, not fixed: Integer outputs in a tuple equation.** `(r, n) = f(...)` with `n` an Integer output fails with `expected Real, found Integer`.
- **New, not fixed: truncated output lists.** `(xs, f) = boxMinimize(...)` is rejected. MLS §12.4.3 allows truncating the output list.

**Workaround:** straight-line loops only; gating by arithmetic (`x + active*(proposed - x)`).

## 3. Panic on an array comprehension inside `when`

```modelica
when sample(0,1) then
  th = {min(hi[j], max(lo[j], pre(th[j]) - lr*g[j])) for j in 1:n};
end when;
```
Panic: `crates/rumoca-phase-dae/src/construction/expression.rs:1760: analysis proves the exact comprehension occurrence`.

**Workaround:** move the update into a function.

## 4. Connector arrays sized from another component's parameter

```modelica
CVDLab.Furnace.TubeFurnace f;                       // final parameter Integer n = ...
CVDLab.Gas.PlugFlowTube g(n = f.n);                 // HeatPort wall[n]
equation for i in 1:f.n loop connect(g.wall[i], f.bore[i]); end for;
```
Error: `ToDae: unsupported Flat semantic owner aggregate expression: record field Q_flow (then T) read here selects no record-array coordinate`. It compiles with `g(n = 18)`.

**Workaround:** compute `n` once in the system model and pass it to both components.

**Fixed upstream-first** on branch `fix-connector-array-size-from-component-param` (commit 127844ae8, on origin/main 8a4f7cdd5; not yet pushed). Root cause: instantiation evaluated `component.member` only for records (`rumoca-eval-ast/src/eval_instantiate/mod.rs`), so `w.n` on a model instance stayed unevaluated and `g.wall` was never expanded.

`sum(furnace.bore.Q_flow)` was not a separate bug: it works on upstream main once the size is known. It failed here only because of the sizing bug.

## 5. Package constants in model-scope comprehensions and array sizes

```modelica
final parameter Real w[CVDLab.Learning.nWeights] = {f(i) for i in 1:CVDLab.Learning.nWeights};
final parameter Real wHeld[D.n] = {1 - D.calibration[i] for i in 1:D.n};   // import D = ...
```
Error: `Flatten: for-equation range end must be a constant integer or parameter (scope <root>, got CVDLab.Learning.nWeights)`. A literal `constant Integer nW = 25;` declared in the model works. So does the elementwise expression `ones(D.n) - D.calibration`.

## 6. MLS §11.2 check is stricter than necessary

```modelica
for j in 1:4 loop qp := q; qp[j] := q[j] + h; ... end for;
```
Error: `assignment to the entire array qp inside a for-loop that also subscripts it with the loop variable`. Whole-array assignment followed by element assignment is a common finite-difference pattern.

**Workaround:** `qp := {q[i] + (if i == j then h else 0) for i in 1:4};`

## 7. Runtime-computed integer indices into state arrays

`Integer tcCell[3]; equation tcCell[z] = ...; der(T[z]) = furnace.Th[tcCell[z]] - ...;` compiles, then fails at runtime with `WASM source gather fault ... IndexBounds`. The same code with `final parameter Integer tcCell[3] = {...}` works. If the compiler can't support this, it should be a compile-time error rather than a runtime fault.

## 7b. Multi-output equations cannot write into array elements

```modelica
Real r[3];
equation
  (a, b, r[1]) = f(x);
```
Error: `ToDae: unsupported Flat semantic owner multi-output equation: a receiving tuple slot must receive one whole function result`. Separate scalars (`Real r1, r2, r3;`) work. MLS §8.3.1 allows any component reference in the output list.

## 10. Post-event algebraic projection rejects a numerically zero residual

Found 2026-12-07 while building the surrogate dataset. Not filed; logged here for discussion.

Repro (cvd_web, headless): simulate `CVDLab.Examples.StandardRecipe` with `recipe.Tgrowth = 1333.15`, `recipe.FCH4Growth = 10`, `recipe.FH2Growth = 10` up to 60 s after growth starts (`tEnd = 4905 + 60`, `dt = 30`):

```
algebraic projection did not establish coordinate convergence: worst scaled residual row=321
target=growth.pH2[2] value=-3.556183e-17 ratio=...
```

- The failure comes 5-60 s after CH4 switches on, while nucleation (about 1e5 /mm2/min) saturates and coverage runs to 1.
- Whether a run fails depends on the output interval `dt`. The same recipe with `tGrowth = 5 min` and a different `tEnd` completed. So it depends on the step and event sequence, not on the physics.
- The reported residual (-3.6e-17) is zero to machine precision. The scaled tolerance appears to be derived from a near-zero row scale. Other failures name `growth.v[i]` with large values right at the CH4 step event (e.g. `value=-2.2e2`, `ratio=1.06e10`).
- Only the default solver exists in the npm build (`rk45` fails the same way; `bdf`, `radau` and others are not compiled in).
- Workarounds in CVD Lab: the surrogate's recipe space keeps CH4/H2 <= 1 (H2 10-40 sccm), where failures are rare, and `scripts/generate-twin-runs.mjs` retries a failed run with a different output interval and records any run that still fails.

## 11. Compile time of large parameter arrays bound to expressions

Found 2026-12-07 building `Surrogate.TrainEnsemble` (five networks, 1210 weights, Adam state 4 x 1210). Not filed.

- `final parameter Real lo[1210] = fill(-wBound, 1210)` with `wBound` a parameter adds about 25 s to session creation; `fill(-20, 1210)` adds nothing.
- Parameters bound to function calls look evaluated once per element: `parameter Real Xpool[8000] = poolFeatures(2000, 301)` took 8 minutes and then hit `RuntimeError: unreachable`.
- 2380 top-level `input`s add about 14 s over the same arrays as parameters.
- A model with the 4 x 1210 Adam state and 2380 data parameters takes about 10 s to compile; an Adam iteration then takes 4 ms.

Workarounds: literal bounds; data packages written pre-padded so parameters bind to package constants directly; the candidate pool is generated inside the acquisition function; active learning compiles one session with inputs and reuses it (`set_inputs`, `reset`).

## 12. Single-file diagnostics: false errors on size()-dependent function outputs

`lsp_diagnostics(text)` on a package file (workspace synced without that file) reports `unevaluable array dimensions for 'L': dimension expression could not be evaluated: div(size(z, 1), 3)` and similar for every function whose output is sized from an input (`output Real v[size(T, 1)]`), 50 errors over the shipped workspace. The same functions compile and simulate. With the file also present in the workspace, every file instead reports `Duplicate class ... with non-identical definition` (see #9). The source pane subtracts the shipped file's diagnostics so only errors introduced by an edit are shown.

## 8. Performance

- **Sessions on models with no continuous states fall back to the interpreter.** *Fixed upstream-first on branch `fix-session-no-continuous-states` (commit cabe02747, local only). The `auto` policy's `NoContinuousStates` refusal in `rumoca-solver` was left over from before zero-state models had a compiled host; it is removed.* The receipt reads `{"engine":"interpreter","refusal":"no_continuous_states"}`. For `ValidateKinetics` (discrete Adam updates only) the interpreter is about 25× slower: 400 iterations took 8.4 s against 0.34 s. Adding `der(wallClock) = 1` makes the session pick `wasm_program`. `simulate_model` (batch) was fast either way.
- **Implicit algebraic rows are declined by the WASM backend.** The receipt lists `torn_assignment_rows ... not compiled by this backend` (9 rows for the implicit plug-flow energy march). Rewriting the march explicitly removed 7 of them.
- **Sample events dominate RK cost.** A 1 s `when sample()` PID made a 9,000 s run take about 20 min in WASM and 19 s natively for 600 s. Measured natively: about 38 RHS evaluations per simulated second at roughly 0.85 ms each, with 694 variables. The event-free PI took the same 600 s to 2.3 s.
- **The WASM build has no BDF solver.** Passing `solver: 'bdf'` gives `this build does not include the diffsol backend`, so stiff components had to become quasi-steady.
- **Compile time** for the 412-variable furnace is about 4–5 s in WASM.

## 9. Small API notes

- `simulate_model` with an `input` that has only a `start` fails with `input u has neither a checked default nor a runtime value`; a binding (`input Real u = 1`) is needed.
- In `simulate_model_with_workspace_sources`, passing the focus file inside the workspace too gives `Duplicate class ... with non-identical definition`. CVD Lab passes a tiny `extends` wrapper as the focus source instead.
- `get_bundled_source_root_manifest()` returns no archives, so the `Rumoca` Modelica library (`Optimization`, `NeuralNetworks`) is not available in the npm build.

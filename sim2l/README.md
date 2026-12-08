# CVD Lab Sim2L

`cvd_recipe.ipynb` runs one recipe through the CVD Lab furnace twin, exported as an FMI 2 source FMU (`CVDRecipe.fmu`) by the Rumoca compiler from the same Modelica as the browser page. Inputs and outputs are declared in the notebook's `%%yaml INPUTS` / `%%yaml OUTPUTS` cells (copied in `cvd_recipe.yaml`), in the nanoHUB SimTool format; the `parameters` cell is papermill-compatible.

Run it anywhere with Python 3, `fmpy`, `numpy` and a C compiler (FMPy builds the FMU binary on first use):

    pip install fmpy numpy yamlmagic papermill
    papermill cvd_recipe.ipynb out.ipynb -p Tgrowth 1060 -p FCH4 0.41 -p FH2 10 -p tGrowth 77

On nanoHUB, publish the folder as a Sim2L; `simtool` validates the inputs and stores the outputs in ResultsDB.

The FMU is in `public/export/sim2l.zip` (built by `node scripts/build-exports.mjs`) and on the page's Export step.

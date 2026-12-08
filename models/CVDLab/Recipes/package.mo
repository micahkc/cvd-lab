// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Recipes "Recipes for the furnace twin: each sets only what it changes from the defaults"

  // The twin is CVDLab.Examples.TubeCVD (step 1). Its `recipe` component takes:
  //   Tgrowth [K], ramp [K/min], tAnneal [s], tGrowth [s], FCH4Growth, FH2Growth, FH2Anneal, FAr [sccm], P [Pa]
  // Defaults: 1308.15 K (1035 °C), 20 K/min, 1800 s anneal, 1800 s growth, 1 sccm CH4, 10 sccm H2, 50 Pa.

  model Standard "1035 °C, 1 sccm CH4 in 10 sccm H2, 30 min growth"
    extends CVDLab.Examples.TubeCVD;
    annotation(experiment(StopTime = 9000, Interval = 10));
  end Standard;

  model FastGrowth "1035 °C, 5 sccm CH4, 10 min growth: a full film quickly, with small domains"
    extends CVDLab.Examples.TubeCVD(recipe(FCH4Growth = 5, tGrowth = 600));
    annotation(experiment(StopTime = 8000, Interval = 10));
  end FastGrowth;

  model LargeDomains "1060 °C, 0.8 sccm CH4 in 27 sccm H2, 135 min growth: large domains, slowly"
    extends CVDLab.Examples.TubeCVD(recipe(Tgrowth = 1333.15, FCH4Growth = 0.8, FH2Growth = 27, tGrowth = 8100));
    annotation(experiment(StopTime = 16000, Interval = 10));
  end LargeDomains;

  model LowTemperature "980 °C, otherwise standard: too cold, the film does not close in 30 min"
    extends CVDLab.Examples.TubeCVD(recipe(Tgrowth = 1253.15));
    annotation(experiment(StopTime = 9000, Interval = 10));
  end LowTemperature;

  annotation(Documentation(info = "<html><p>Recipes that step 2 of the page simulates.</p></html>"));
end Recipes;

// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Recipes "Recipes for the furnace twin: one full recipe, and variants that differ from it only in parameter values"

  model Standard "1035 °C, 1 sccm CH4 in 10 sccm H2, 30 min growth"
    // The whole recipe. Edit a value here, or in a variant below, and press Simulate.
    parameter Real growthTemperature = 1035 "Anneal and growth temperature [°C]";
    parameter Real heatingRamp = 20 "Heating rate from room temperature [K/min]";
    parameter Real annealTime = 30 "Hold in H2 before growth [min]";
    parameter Real growthTime = 30 "Growth with CH4 flowing [min]";
    parameter Real methaneFlow = 1 "CH4 during growth [sccm]";
    parameter Real hydrogenFlow = 10 "H2 during growth [sccm]";
    parameter Real annealHydrogenFlow = 10 "H2 during ramp, anneal and cool-down [sccm]";
    parameter Real argonFlow = 0 "Ar throughout [sccm]";
    parameter Real pressure = 50 "Tube pressure [Pa]";
    parameter Real zoneOffset[3] = {0, 0, 0} "Setpoint offset of each heater zone [K]";

    // The furnace twin from step 1, run with this recipe (the twin works in K and s).
    extends CVDLab.Examples.TubeCVD(recipe(
      Tgrowth = growthTemperature + 273.15, ramp = heatingRamp, tAnneal = 60*annealTime, tGrowth = 60*growthTime,
      FCH4Growth = methaneFlow, FH2Growth = hydrogenFlow, FH2Anneal = annealHydrogenFlow, FAr = argonFlow,
      P = pressure, dTzone = zoneOffset));
    annotation(experiment(StopTime = 9000, Interval = 10));
  end Standard;

  model FastGrowth "5 sccm CH4 for 10 min: a full film quickly, with small domains"
    extends Standard(methaneFlow = 5, growthTime = 10);
  end FastGrowth;

  model LargeDomains "1060 °C, 0.8 sccm CH4 in 27 sccm H2 for 135 min: large domains, slowly"
    extends Standard(growthTemperature = 1060, methaneFlow = 0.8, hydrogenFlow = 27, growthTime = 135);
  end LargeDomains;

  model LowTemperature "980 °C: too cold, the film does not close in 30 min"
    extends Standard(growthTemperature = 980);
  end LowTemperature;

  annotation(Documentation(info = "<html><p>Recipes that step 2 of the page simulates.</p></html>"));
end Recipes;

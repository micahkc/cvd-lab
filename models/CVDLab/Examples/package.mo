// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Examples "Runnable experiments"

  model TubeCVD "Complete twin: recipe, zone control, furnace, gas, copper foil and graphene growth"
    parameter Integer nEnd = 2 "Unheated cells at each end";
    parameter Integer nPerZone = 2 "Cells per heater zone (discretization)";
    parameter Integer nS = nPerZone "Foil cells (the foil spans the centre zone)";
    final parameter Integer n = 2*nEnd + 3*nPerZone "Axial cells";
    parameter Integer substrateFirst = nEnd + nPerZone + 1 "First foil cell (start of the centre zone)";
    parameter Real theta[Kinetics.nTheta] = Kinetics.Parameters.prior "Kinetic parameters";
    parameter Real zoneHealth[3] = {1, 1, 1} "Deliverable fraction of each heater's rating";
    parameter Real Pmax = 1500 "Heater rating per zone [W]";
    parameter Real tauTC = 10 "Thermocouple time constant [s] (sheathed type K/S)";
    parameter Real Tamb = 298.15;

    Control.RecipeSequencer recipe(T0 = Tamb);
    Control.ZonePI pid1(umax = Pmax), pid2(umax = Pmax), pid3(umax = Pmax);
    Control.HeaterZone heater1(Pmax = Pmax, health = zoneHealth[1]);
    Control.HeaterZone heater2(Pmax = Pmax, health = zoneHealth[2]);
    Control.HeaterZone heater3(Pmax = Pmax, health = zoneHealth[3]);
    Furnace.TubeFurnace furnace(nEnd = nEnd, nPerZone = nPerZone, Tamb = Tamb, T0 = Tamb);
    Gas.MassFlowController mfcCH4(fullScale = 10), mfcH2(fullScale = 100), mfcAr(fullScale = 500);
    Gas.PlugFlowTube gas(n = n, dx = furnace.dx, Di = furnace.Di, Tin = Tamb);
    Furnace.Substrate foil(nS = nS, dx = furnace.dx);
    Kinetics.GrapheneGrowth growth(nS = nS, theta = theta, cellArea = foil.width*furnace.dx);

    Real Ttc[3](each start = Tamb, each fixed = true) "Zone control thermocouples [K]";
    Real coverage "Mean foil coverage";
    Real domainSize "Mean domain diameter over the foil [um]";
    Real foilT "Mean foil temperature [K]";
    Real heaterPower "Total heater power [W]";
    Real energyResidual "d(stored)/dt - (power in - losses) [W]; zero for a consistent balance";
    final parameter Integer tcCell[3] = {nEnd + (z - 1)*nPerZone + div(nPerZone, 2) + 1 for z in 1:3} "Thermocouple cells";
  equation
    for z in 1:3 loop
      tauTC*der(Ttc[z]) = furnace.Th[tcCell[z]] - Ttc[z];
    end for;
    pid1.r = recipe.Tset[1];
    pid2.r = recipe.Tset[2];
    pid3.r = recipe.Tset[3];
    pid1.y = Ttc[1];
    pid2.y = Ttc[2];
    pid3.y = Ttc[3];
    heater1.command = pid1.u;
    heater2.command = pid2.u;
    heater3.command = pid3.u;
    furnace.P[1] = heater1.P;
    furnace.P[2] = heater2.P;
    furnace.P[3] = heater3.P;

    mfcCH4.setpoint = recipe.FCH4;
    mfcH2.setpoint = recipe.FH2;
    mfcAr.setpoint = recipe.FArSet;
    gas.FCH4 = mfcCH4.flow_;
    gas.FH2 = mfcH2.flow_;
    gas.FAr = mfcAr.flow_;
    gas.P = recipe.Pset;

    for i in 1:n loop
      connect(gas.wall[i], furnace.bore[i]);
    end for;
    for j in 1:nS loop
      connect(foil.wall[j], furnace.bore[substrateFirst + j - 1]);
    end for;
    for i in 1:n loop
      gas.rC[i] = if i >= substrateFirst and i < substrateFirst + nS then growth.rC[i - substrateFirst + 1] else 0;
      gas.Qsub[i] = if i >= substrateFirst and i < substrateFirst + nS then foil.Qgas[i - substrateFirst + 1] else 0;
    end for;
    for j in 1:nS loop
      foil.Tgas[j] = gas.Tg[substrateFirst + j - 1];
      growth.T[j] = foil.Ts[j];
      growth.pCH4[j] = gas.pCH4[substrateFirst + j - 1];
      growth.pH2[j] = gas.pH2[substrateFirst + j - 1];
    end for;

    coverage = sum(growth.coverage)/nS;
    domainSize = sum(growth.domainSize)/nS;
    foilT = sum(foil.Ts)/nS;
    heaterPower = heater1.P + heater2.P + heater3.P;
    energyResidual = der(furnace.Estored) - (heaterPower + sum(furnace.Qbore) - furnace.Ploss);
    annotation(experiment(StopTime = 9000, Interval = 10));
  end TubeCVD;

  model StandardRecipe "Standard: 1035 °C, 1 sccm CH4 in 10 sccm H2, 30 min growth"
    extends TubeCVD;
    annotation(experiment(StopTime = 9000, Interval = 10));
  end StandardRecipe;

  model FastGrowth "Fast: 1035 °C, 5 sccm CH4, 10 min growth (full film quickly, small domains)"
    extends TubeCVD(recipe(FCH4Growth = 5, tGrowth = 600));
    annotation(experiment(StopTime = 8000, Interval = 10));
  end FastGrowth;

  model LargeDomains "Large domains: 1060 °C, 0.8 sccm CH4 in 27 sccm H2, 135 min growth"
    extends TubeCVD(recipe(Tgrowth = 1333.15, FCH4Growth = 0.8, FH2Growth = 27, tGrowth = 8100));
    annotation(experiment(StopTime = 16000, Interval = 10));
  end LargeDomains;

  model LowTemperature "Too cold: 980 °C, otherwise standard (the film does not close in 30 min)"
    extends TubeCVD(recipe(Tgrowth = 1253.15));
    annotation(experiment(StopTime = 9000, Interval = 10));
  end LowTemperature;

  annotation(Documentation(info = "<html><p>Runnable experiments.</p></html>"));
end Examples;

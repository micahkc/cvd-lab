// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Gas "Mass-flow controllers and gas transport"

  block MassFlowController "Mass-flow controller: delivers the clamped setpoint"
    parameter Real fullScale = 100 "Full-scale flow [sccm]";
    input Real setpoint "Requested flow [sccm]";
    Real flow_ "Delivered flow [sccm]";
  equation
    flow_ = noEvent(min(fullScale, max(0, setpoint)));
    annotation(Documentation(info = "<html><p>A thermal MFC settles in about a second; recipe steps last
minutes, so the response is treated as instantaneous.</p></html>"));
  end MassFlowController;

  model PlugFlowTube "Quasi-steady 1-D plug flow of CH4, H2 and Ar with wall heat exchange and carbon uptake"
    parameter Integer n = 18 "Axial cells";
    parameter Real dx = 0.05 "Cell length [m]";
    parameter Real Di = 0.045 "Bore diameter [m]";
    parameter Real hWall = 10 "Wall-to-gas heat transfer coefficient [W/(m2 K)] (laminar estimate)";
    parameter Real Tin = 298.15 "Inlet gas temperature [K]";
    parameter Real cpCH4 = 70 "CH4 molar heat capacity near 1000 K [J/(mol K)] (NIST)";
    parameter Real cpH2 = 30 "H2 molar heat capacity near 1000 K [J/(mol K)] (NIST)";
    parameter Real cpAr = 20.8 "Ar molar heat capacity [J/(mol K)] (NIST)";
    input Real FCH4 "CH4 feed [sccm]";
    input Real FH2 "H2 feed [sccm]";
    input Real FAr "Ar feed [sccm]";
    input Real P "Tube pressure [Pa]";
    input Real rC[n] "Carbon taken up by the substrate in each cell [mol/s]";
    input Real Qsub[n] "Heat passed from gas to substrate in each cell [W]";
    Interfaces.HeatPort wall[n] "Bore surface";
    Real nCH4[n] "CH4 molar flow leaving cell [mol/s]";
    Real nH2[n] "H2 molar flow leaving cell [mol/s]";
    Real nAr "Ar molar flow [mol/s]";
    Real Tg[n] "Gas temperature [K]";
    Real yCH4[n] "CH4 mole fraction";
    Real yH2[n] "H2 mole fraction";
    Real pCH4[n] "CH4 partial pressure [Pa]";
    Real pH2[n] "H2 partial pressure [Pa]";
    Real velocity[n] "Mean gas velocity [m/s]";
    Real Qwall[n] "Heat from the wall into the gas [W]";
    Real Twall[n] "Wall temperature [K]";
  protected
    final parameter Real Aw = CVDLab.pi*Di*dx;
    final parameter Real Ab = CVDLab.pi*Di^2/4;
    Real ndot[n];
    Real cpFlow[n];
    constant Real tiny = 1e-15;
  equation
    nAr = FAr*CVDLab.sccm;
    nCH4[1] = FCH4*CVDLab.sccm - rC[1];
    nH2[1] = FH2*CVDLab.sccm + 2*rC[1];
    for i in 2:n loop
      nCH4[i] = nCH4[i - 1] - rC[i];
      nH2[i] = nH2[i - 1] + 2*rC[i];
    end for;
    for i in 1:n loop
      ndot[i] = nCH4[i] + nH2[i] + nAr + tiny;
      yCH4[i] = nCH4[i]/ndot[i];
      yH2[i] = nH2[i]/ndot[i];
      pCH4[i] = yCH4[i]*P;
      pH2[i] = yH2[i]*P;
      cpFlow[i] = cpCH4*nCH4[i] + cpH2*nH2[i] + cpAr*nAr + tiny;
      velocity[i] = ndot[i]*CVDLab.Rgas*Tg[i]/(max(P, 1)*Ab);
      Twall[i] = wall[i].T;
      Qwall[i] = hWall*Aw*(Twall[i] - Tg[i]);
      wall[i].Q_flow = Qwall[i];
    end for;
    // Explicit downstream march: cpFlow*(Tg[i] - Tg[i-1]) = hA*(Twall[i] - Tg[i]) - Qsub[i]
    Tg[1] = (cpFlow[1]*Tin + hWall*Aw*Twall[1] - Qsub[1])/(cpFlow[1] + hWall*Aw);
    for i in 2:n loop
      Tg[i] = (cpFlow[i]*Tg[i - 1] + hWall*Aw*Twall[i] - Qsub[i])/(cpFlow[i] + hWall*Aw);
    end for;
    annotation(Documentation(info = "<html>
<p>The residence time of a cell (milliseconds at 50 Pa, seconds at 1 atm) is far shorter than the
process (minutes to hours), so composition and gas temperature are solved as quasi-steady
balances marching downstream. Carbon taken up by the foil leaves as graphene and returns two H2.
Axial diffusion is neglected: carbon uptake is a tiny fraction of the CH4 feed, so the
composition is nearly uniform either way.</p></html>"));
  end PlugFlowTube;

  annotation(Documentation(info = "<html><p>Gas feed and transport.</p></html>"));
end Gas;

// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Furnace "Tube furnace thermal model"

  model TubeFurnace "Three-zone tube furnace by the method of lines: heater hot face, quartz wall and insulation in each axial cell"
    parameter Integer nEnd = 3 "Unheated cells at each end";
    parameter Integer nPerZone = 4 "Cells per heater zone";
    constant Integer nZones = 3;
    final parameter Integer n = 2*nEnd + nZones*nPerZone "Axial cells";
    parameter Real L = 0.9 "Tube length inside the furnace body [m]";
    final parameter Real dx = L/n "Cell length [m]";
    parameter Real Dt = 0.050 "Quartz tube outer diameter [m] (typical 2 in tube)";
    parameter Real tq = 0.0025 "Quartz wall thickness [m]";
    final parameter Real Di = Dt - 2*tq "Quartz inner diameter [m]";
    parameter Real Dh = 0.080 "Heater hot-face diameter [m]";
    parameter Real Do = 0.240 "Insulation outer diameter [m]";
    parameter Real kq = 1.4 "Fused quartz thermal conductivity [W/(m K)] (datasheet, ~20-100 C)";
    parameter Real rhoq = 2200 "Fused quartz density [kg/m3] (datasheet)";
    parameter Real cq = 1050 "Fused quartz specific heat [J/(kg K)] (datasheet, mid-range)";
    parameter Real ki = 0.15 "Ceramic fibre insulation conductivity [W/(m K)] (datasheet, ~800 C, 128 kg/m3 blanket)";
    parameter Real rhoi = 128 "Insulation density [kg/m3] (datasheet)";
    parameter Real ci = 1100 "Insulation specific heat [J/(kg K)] (datasheet)";
    parameter Real ChPerLength = 6000 "Heater coil and hot-face heat capacity per metre [J/(K m)] (placeholder)";
    parameter Real kAxialHot = 0.05 "Axial conductance between hot-face cells [W/K] (placeholder)";
    parameter Real epsHq = 0.7 "Effective emissivity, heater to quartz (placeholder)";
    parameter Real fAxialRad = 1.0 "View-factor scale for radiation along the tube bore (placeholder)";
    parameter Real hOut = 8 "Outer shell convection coefficient [W/(m2 K)] (natural convection estimate)";
    parameter Real Gend = 0.5 "Conduction to each end flange [W/K] (placeholder)";
    parameter Real epsEnd = 0.5 "Emissivity of the open tube ends (placeholder)";
    parameter Real lossScale = 1 "Multiplier on all ambient losses (residual-loss hook)";
    parameter Real Tamb = 298.15 "Ambient temperature [K]";
    parameter Real T0 = 298.15 "Initial temperature [K]";

    input Real P[nZones] "Heater electrical power per zone [W]";
    Interfaces.HeatPort bore[n] "Inner bore surface of the quartz tube";

    Real Th[n](each start = T0, each fixed = true, each nominal = 1000) "Heater hot face [K]";
    Real Tq[n](each start = T0, each fixed = true, each nominal = 1000) "Quartz wall [K]";
    Real Ti[n](each start = T0, each fixed = true, each nominal = 1000) "Insulation [K]";
    Real Pcell[n] "Electrical power deposited in each cell [W]";
    Real Qhq[n] "Radiation heater to quartz [W]";
    Real Qloss[n] "Heat lost to ambient by each cell [W]";
    Real Qaxq[n + 1] "Axial heat flow in the bore and quartz, cell i-1 to i [W]";
    Real Qaxh[n + 1] "Axial heat flow in the hot face, cell i-1 to i [W]";
    Real Ploss "Total loss to ambient [W]";
    Real Estored "Stored thermal energy relative to ambient [J]";
    Real Qbore[n] "Heat entering through the bore of each cell [W]";

  protected
    final parameter Real rh = Dh/2;
    final parameter Real ro = Do/2;
    final parameter Real rm = sqrt(rh*ro);
    final parameter Real Ch = ChPerLength*dx;
    final parameter Real Cq = rhoq*cq*pi/4*(Dt^2 - Di^2)*dx;
    final parameter Real Ci = rhoi*ci*pi/4*(Do^2 - Dh^2)*dx;
    final parameter Real Ghi = 2*pi*ki*dx/log(rm/rh);
    final parameter Real Gio = 1/(log(ro/rm)/(2*pi*ki*dx) + 1/(hOut*pi*Do*dx));
    final parameter Real Aq = pi*Dt*dx;
    final parameter Real Abore = pi*Di^2/4;
    final parameter Real GaxQuartz = kq*pi/4*(Dt^2 - Di^2)/dx;
    constant Real pi = CVDLab.pi;
    constant Real sigma = CVDLab.sigma;
  equation
    for i in 1:n loop
      Pcell[i] = if i > nEnd and i <= nEnd + nZones*nPerZone then P[div(i - nEnd - 1, nPerZone) + 1]/nPerZone else 0;
      Qhq[i] = epsHq*sigma*Aq*(Th[i]^4 - Tq[i]^4);
    end for;
    Qaxq[1] = -lossScale*(Gend*(Tq[1] - Tamb) + epsEnd*sigma*Abore*(Tq[1]^4 - Tamb^4));
    Qaxq[n + 1] = lossScale*(Gend*(Tq[n] - Tamb) + epsEnd*sigma*Abore*(Tq[n]^4 - Tamb^4));
    Qaxh[1] = 0;
    Qaxh[n + 1] = 0;
    for i in 2:n loop
      Qaxq[i] = GaxQuartz*(Tq[i - 1] - Tq[i]) + fAxialRad*sigma*Abore*(Tq[i - 1]^4 - Tq[i]^4);
      Qaxh[i] = kAxialHot*(Th[i - 1] - Th[i]);
    end for;
    for i in 1:n loop
      Ch*der(Th[i]) = Pcell[i] - Qhq[i] - Ghi*(Th[i] - Ti[i]) + Qaxh[i] - Qaxh[i + 1];
      Cq*der(Tq[i]) = Qhq[i] + Qbore[i] + Qaxq[i] - Qaxq[i + 1];
      Ci*der(Ti[i]) = Ghi*(Th[i] - Ti[i]) - lossScale*Gio*(Ti[i] - Tamb);
      bore[i].T = Tq[i];
      Qbore[i] = bore[i].Q_flow;
      Qloss[i] = lossScale*Gio*(Ti[i] - Tamb);
    end for;
    Ploss = sum(Qloss) - Qaxq[1] + Qaxq[n + 1];
    Estored = Ch*sum(Th) + Cq*sum(Tq) + Ci*sum(Ti) - n*(Ch + Cq + Ci)*Tamb;
    annotation(Documentation(info = "<html>
<p>Each axial cell has three thermal nodes: the heater hot face (coil plus fibre face),
the quartz wall and the insulation. Heater power is split evenly across the cells of its zone.
Heat moves by radiation from heater to quartz, conduction through the insulation to the shell,
axial conduction in quartz and hot face, and radiation along the bore. The open tube ends lose
heat by radiation and flange conduction. <code>bore</code> exchanges heat with the gas and the substrate.</p>
<p>Energy balance: d(Estored)/dt = sum(P) + sum(bore.Q_flow) - Ploss.</p>
</html>"));
  end TubeFurnace;

  model Substrate "Copper foil on the tube floor, quasi-steady energy balance per covered cell"
    parameter Integer nS = 4 "Covered cells";
    parameter Real dx = 0.05 "Cell length [m]";
    parameter Real width = 0.02 "Foil width [m]";
    parameter Real thickness = 25e-6 "Foil thickness [m] (25 um foil is typical)";
    parameter Real eps = 0.08 "Copper emissivity, both faces (literature range 0.03-0.1)";
    parameter Real h = 10 "Gas-to-foil convection [W/(m2 K)] (estimate)";
    final parameter Real A = 2*width*dx "Two-sided foil area per cell [m2]";
    Interfaces.HeatPort wall[nS] "Exchange with the quartz wall";
    input Real Tgas[nS] "Local gas temperature [K]";
    Real Ts[nS](each nominal = 1000) "Foil temperature [K]";
    Real Tw[nS] "Wall temperature seen by the foil [K]";
    Real Qwall[nS] "Radiation from the wall into the foil [W]";
    Real Qgas[nS] "Convective heat from gas [W]";
  protected
    Real hr[nS] "Linearized radiation coefficient [W/(m2 K)]";
  equation
    for j in 1:nS loop
      Tw[j] = wall[j].T;
      hr[j] = 4*eps*CVDLab.sigma*Tw[j]^3;
      Ts[j] = (hr[j]*Tw[j] + h*Tgas[j])/(hr[j] + h);
      Qwall[j] = hr[j]*A*(Tw[j] - Ts[j]);
      Qgas[j] = h*A*(Tgas[j] - Ts[j]);
      wall[j].Q_flow = Qwall[j];
    end for;
    annotation(Documentation(info = "<html>
<p>A 25 um copper foil holds about 0.2 J/K per cell and responds to the wall and gas within about a
second, so its energy balance is solved as quasi-steady: wall radiation (linearized at the wall
temperature) balances gas convection. This removes a one-second time constant that would
otherwise force small integration steps across a multi-hour recipe.</p></html>"));
  end Substrate;

  annotation(Documentation(info = "<html><p>Thermal model of the furnace body, tube and foil.</p></html>"));
end Furnace;

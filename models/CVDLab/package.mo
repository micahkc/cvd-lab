// SPDX-License-Identifier: Apache-2.0
package CVDLab "Digital twin of a three-zone CVD tube furnace growing graphene on copper"
  constant Real kB = 8.617333262e-5 "Boltzmann constant [eV/K]";
  constant Real sigma = 5.670374419e-8 "Stefan-Boltzmann constant [W/(m2 K4)]";
  constant Real Rgas = 8.314462618 "Molar gas constant [J/(mol K)]";
  constant Real NA = 6.02214076e23 "Avogadro constant [1/mol]";
  constant Real sccm = 7.436e-7 "One standard cubic centimetre per minute in mol/s (0 C, 1 atm)";
  constant Real pi = 3.141592653589793;
  annotation(Documentation(info = "<html>
<p>CVD Lab models a horizontal quartz tube furnace with three heater zones,
mass-flow controlled CH4/H2/Ar feed and a copper foil on which graphene nucleates
and grows. Everything is written in Modelica and compiled by Rumoca: the plant,
the zone controllers, the kinetics, the fit losses with their hand-written
reverse-mode pullbacks, the Adam optimizer that calibrates the twin, and the
neural-network surrogate trained on twin runs.</p>
<ul>
<li><b>Furnace</b>: heater hot face, quartz wall and insulation per axial cell (method of lines)</li>
<li><b>Gas</b>: mass-flow controllers and a quasi-steady plug-flow tube</li>
<li><b>Kinetics</b>: Arrhenius edge growth, nucleation with saturation, KJMA coverage</li>
<li><b>Control</b>: zone PI controllers (continuous in the plant, sampled for embedded export) and the recipe sequencer</li>
<li><b>Learning</b>: loss functions, pullbacks, Adam</li>
<li><b>Validation</b>: replays of published measurements (Rein 2024, Li 2010)</li>
<li><b>Design</b>: recipe optimization through the kinetics march or the surrogate</li>
<li><b>Surrogate</b>: an ensemble of small networks trained on twin runs, and the active-learning acquisition</li>
</ul>
<p>Every kinetic parameter states where its value came from: literature, fitted or placeholder.</p>
</html>"));
end CVDLab;
